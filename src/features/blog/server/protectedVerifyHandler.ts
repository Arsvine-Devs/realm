import { createAccessGrantCookie } from '@/shared/lib/content/access-grant';
import { normalizeNextPath, SAFE_GROUP_PATTERN } from '@/shared/lib/content/access-api';
import { enforceRateLimit } from '@/shared/lib/content/rate-limit';
import { getClientAddress, jsonResponse, readJsonObject } from '@/shared/server/http';
import { getRuntimeClient } from '@/shared/server/runtime';

const MAX_TOTP_TOKEN_LENGTH = 16;

function expandIPv6Groups(raw: string): number[] | null {
  const halves = raw.split('::');
  if (halves.length > 2) return null;
  const parsePart = (part: string) => {
    if (!part) return [] as number[];
    const items = part.split(':');
    const out: number[] = [];
    for (const item of items) {
      if (!/^[0-9a-f]{1,4}$/i.test(item)) return null;
      out.push(Number.parseInt(item, 16));
    }
    return out;
  };
  const left = parsePart(halves[0] ?? '');
  const right = halves.length === 2 ? parsePart(halves[1] ?? '') : [];
  if (!left || !right) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function getSubnetBucket(rawIp: string): string {
  const ip = rawIp.trim().toLowerCase();
  if (!ip || ip === 'unknown') return 'unknown';
  const mappedPrefix = '::ffff:';
  const v4Candidate = ip.startsWith(mappedPrefix) ? ip.slice(mappedPrefix.length) : ip;
  const v4Parts = v4Candidate.split('.');
  if (v4Parts.length === 4 && v4Parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)) {
    return `${v4Parts[0]}.${v4Parts[1]}.${v4Parts[2]}.0/24`;
  }
  const groups = expandIPv6Groups(ip);
  if (!groups) return 'unknown';
  return `${groups[0]!.toString(16)}:${groups[1]!.toString(16)}:${groups[2]!.toString(16)}::/48`;
}

export default async function handler(request: Request) {
  const body = await readJsonObject(request);
  const group = typeof body.group === 'string' ? body.group.trim() : '';
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const next = normalizeNextPath(body.next);
  const headers = { 'Cache-Control': 'private, no-store' };

  if (!group || !token) {
    return jsonResponse(
      {
        ok: false,
        error: { code: 'VALIDATION_FAILED', message: 'Missing group or token.' },
      },
      { status: 400, headers },
    );
  }

  if (!SAFE_GROUP_PATTERN.test(group) || token.length > MAX_TOTP_TOKEN_LENGTH) {
    return jsonResponse(
      {
        ok: false,
        error: { code: 'VALIDATION_FAILED', message: 'Invalid group or token.' },
      },
      { status: 400, headers },
    );
  }

  const ip = getClientAddress(request);
  const subnet = getSubnetBucket(ip);
  const buckets = [
    { key: `totp:ip:${ip}:${group}`, limit: 5, windowMs: 60_000 },
    { key: `totp:net:${subnet}:${group}`, limit: 12, windowMs: 60_000 },
    { key: `totp:group:${group}`, limit: 20, windowMs: 300_000 },
  ];

  let blocked = false;
  let blockedRetryAfterMs = 0;
  try {
    for (const bucket of buckets) {
      const limiter = await enforceRateLimit(bucket.key, bucket.limit, bucket.windowMs);
      if (!limiter.ok) {
        blocked = true;
        blockedRetryAfterMs = Math.max(0, limiter.retryAfterMs);
        break;
      }
    }
  } catch (error) {
    console.error('[protected-verify] rate limit check failed:', error);
    return jsonResponse(
      {
        ok: false,
        error: { code: 'UPSTREAM_FAILED', message: 'Verification service unavailable.' },
      },
      { status: 503, headers },
    );
  }

  if (blocked) {
    return jsonResponse(
      {
        ok: false,
        error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please try again later.' },
      },
      {
        status: 429,
        headers: {
          ...headers,
          'Retry-After': String(Math.max(1, Math.ceil(blockedRetryAfterMs / 1000))),
        },
      },
    );
  }

  let valid = false;
  try {
    const verification = await getRuntimeClient().totp.verify(group, token);
    valid = verification?.valid === true;
  } catch (error) {
    console.error('[protected-verify] TOTP verification failed:', error);
    return jsonResponse(
      {
        ok: false,
        error: { code: 'UPSTREAM_FAILED', message: 'Verification service unavailable.' },
      },
      { status: 503, headers },
    );
  }

  if (!valid) {
    return jsonResponse(
      {
        ok: false,
        error: { code: 'TOTP_INVALID', message: 'Token is invalid or expired.' },
      },
      { status: 401, headers },
    );
  }

  let cookie: string;
  try {
    cookie = await createAccessGrantCookie(group);
  } catch (error) {
    console.error('[protected-verify] access grant signing failed:', error);
    return jsonResponse(
      {
        ok: false,
        error: { code: 'UPSTREAM_FAILED', message: 'Verification service unavailable.' },
      },
      { status: 503, headers },
    );
  }

  return jsonResponse(
    { ok: true, redirectTo: next },
    {
      headers: { ...headers, 'Set-Cookie': cookie },
    },
  );
}
