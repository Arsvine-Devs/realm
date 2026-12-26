import { enforceRateLimit } from '@/shared/lib/content/rate-limit';
import { getClientAddress, jsonResponse } from './http';

const UPSTREAM =
  'https://v1.hitokoto.cn/?c=d&c=i&c=k&min_length=10&max_length=30&encode=json&charset=utf-8';
const CACHE_TTL_MS = 60_000;
const CACHE_HEADERS = { 'Cache-Control': `public, max-age=${CACHE_TTL_MS / 1000}` };
const FETCH_TIMEOUT_MS = 5_000;
const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 600_000; // 10 min

let cache: { text: string; expiresAt: number } | null = null;

export default async function handler(request: Request) {
  let limiter: Awaited<ReturnType<typeof enforceRateLimit>>;
  try {
    limiter = await enforceRateLimit(
      `hitokoto:${getClientAddress(request)}`,
      RATE_LIMIT_MAX,
      RATE_LIMIT_WINDOW_MS,
    );
  } catch (error) {
    console.error('[hitokoto] rate limit check failed:', error);
    return jsonResponse(
      { error: 'rate_limit_unavailable' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  if (!limiter.ok) {
    return jsonResponse(
      { error: 'rate_limited' },
      {
        status: 429,
        headers: {
          'Cache-Control': 'private, no-store',
          'Retry-After': String(Math.max(1, Math.ceil(limiter.retryAfterMs / 1000))),
        },
      },
    );
  }

  if (cache && cache.expiresAt > Date.now()) {
    return jsonResponse({ text: cache.text }, { headers: CACHE_HEADERS });
  }

  try {
    const upstream = await fetch(UPSTREAM, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!upstream.ok) throw new Error(`upstream ${upstream.status}`);
    const data = await upstream.json();
    const text = typeof data?.hitokoto === 'string' ? data.hitokoto.trim() : '';
    if (!text) throw new Error('empty hitokoto');
    cache = { text, expiresAt: Date.now() + CACHE_TTL_MS };
    return jsonResponse({ text }, { headers: CACHE_HEADERS });
  } catch (err) {
    console.warn('[hitokoto] upstream failed:', (err as Error).message);
    return jsonResponse({ error: 'upstream_unavailable' }, { status: 502 });
  }
}
