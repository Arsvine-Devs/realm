import { createHmac, timingSafeEqual } from 'node:crypto';

import { getRuntimeClient, getRuntimeClientGeneration } from '@/shared/server/runtime';

const ACCESS_COOKIE_NAME = 'arsvine_post_access';
const ACCESS_GRANT_TTL_MS = 60 * 60 * 1000;
const SECRET_NAME = 'ACCESS_GRANT_SECRET';
const SECRET_CACHE_TTL_MS = 5 * 60 * 1000;

type AccessGrantPayload = {
  group: string;
  exp: number;
  sig: string;
};

type CachedSecret = {
  value: string;
  expiresAt: number;
  generation: number;
};

let cachedSecret: CachedSecret | null = null;

async function getSecret(): Promise<string> {
  const now = Date.now();
  const generation = getRuntimeClientGeneration();
  if (cachedSecret && cachedSecret.generation === generation && cachedSecret.expiresAt > now) {
    return cachedSecret.value;
  }

  const rawSecret = await getRuntimeClient().secrets.get(SECRET_NAME);
  const secret = typeof rawSecret === 'string' ? rawSecret.trim() : '';
  if (!secret) {
    cachedSecret = null;
    throw new Error(`Missing ${SECRET_NAME}`);
  }

  if (getRuntimeClientGeneration() === generation) {
    cachedSecret = {
      value: secret,
      expiresAt: Date.now() + SECRET_CACHE_TTL_MS,
      generation,
    };
  }
  return secret;
}

function sign(group: string, exp: number, secret: string) {
  return createHmac('sha256', secret).update(`${group}:${exp}`).digest('base64url');
}

export async function createAccessGrant(
  group: string,
  ttlMs = ACCESS_GRANT_TTL_MS,
): Promise<string> {
  const secret = await getSecret();
  const exp = Date.now() + ttlMs;
  const payload: AccessGrantPayload = {
    group,
    exp,
    sig: sign(group, exp, secret),
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeGrant(value: string): AccessGrantPayload | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as AccessGrantPayload;
    if (
      !parsed ||
      typeof parsed.group !== 'string' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.sig !== 'string'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function verifyAccessGrant(
  rawValue: string | undefined,
  group: string,
): Promise<boolean> {
  if (!rawValue) return false;

  const payload = decodeGrant(rawValue);
  if (!payload) return false;
  if (payload.group !== group) return false;
  if (payload.exp <= Date.now()) return false;

  let secret: string;
  try {
    secret = await getSecret();
  } catch {
    return false;
  }

  const expected = sign(payload.group, payload.exp, secret);
  const left = Buffer.from(payload.sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;

  return timingSafeEqual(left, right);
}

export function getAccessGrantCookieName() {
  return ACCESS_COOKIE_NAME;
}

export async function createAccessGrantCookie(
  group: string,
  ttlMs = ACCESS_GRANT_TTL_MS,
): Promise<string> {
  const value = await createAccessGrant(group, ttlMs);
  const secure = process.env.NODE_ENV === 'production';
  const cookie = [
    `${ACCESS_COOKIE_NAME}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(ttlMs / 1000)}`,
    secure ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ');

  return cookie;
}

export function createClearedAccessGrantCookie() {
  const secure = process.env.NODE_ENV === 'production';
  const cookie = [
    `${ACCESS_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    secure ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ');

  return cookie;
}

export async function hasValidAccessGrant(
  req: { cookies: Partial<Record<string, string>> },
  group: string,
): Promise<boolean> {
  return verifyAccessGrant(req.cookies[ACCESS_COOKIE_NAME], group);
}
