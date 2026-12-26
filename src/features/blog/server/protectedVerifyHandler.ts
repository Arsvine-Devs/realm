import { createAccessGrantCookie } from '@/shared/lib/content/access-grant';
import { normalizeNextPath, SAFE_GROUP_PATTERN } from '@/shared/lib/content/access-api';
import { enforceRateLimit } from '@/shared/lib/content/rate-limit';
import { getClientAddress, jsonResponse, readJsonObject } from '@/shared/server/http';
import { getRuntimeClient } from '@/shared/server/runtime';

const MAX_TOTP_TOKEN_LENGTH = 16;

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

  let limiter: Awaited<ReturnType<typeof enforceRateLimit>>;
  try {
    limiter = await enforceRateLimit(`totp:${getClientAddress(request)}:${group}`, 5, 60_000);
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

  if (!limiter.ok) {
    return jsonResponse(
      {
        ok: false,
        error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please try again later.' },
      },
      {
        status: 429,
        headers: {
          ...headers,
          'Retry-After': String(Math.max(1, Math.ceil(limiter.retryAfterMs / 1000))),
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
