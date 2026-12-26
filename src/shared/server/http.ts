import { readEnv } from '@arsvine/sdk/env';
import { readRequestContext } from '@arsvine/sdk/runtime';

const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';

export function jsonResponse(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', JSON_CONTENT_TYPE);
  }
  return new Response(JSON.stringify(body), { ...init, headers });
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function parseCookieHeader(rawCookie: string | null): Record<string, string> {
  if (!rawCookie) return {};

  return Object.fromEntries(
    rawCookie.split(';').flatMap((part) => {
      const [rawName, ...rawValue] = part.trim().split('=');
      if (!rawName || rawValue.length === 0) return [];
      try {
        return [[rawName, decodeURIComponent(rawValue.join('='))]];
      } catch {
        return [];
      }
    }),
  );
}

export function isProxyTrusted() {
  const configured = readEnv('TRUST_PROXY')?.toLowerCase();
  if (configured) {
    return configured === '1' || configured === 'true' || configured === 'yes';
  }
  return false;
}

export function getClientAddress(request: Request) {
  // Caddy strips client-spoofed headers and stamps X-Ars-Edge (edge=cf|eo) alongside
  // sanitized X-Forwarded-For / X-Real-IP; trust those directly when present.
  const ctx = readRequestContext(request.headers);
  if (ctx.edge !== 'unknown' && ctx.clientIp) {
    return ctx.clientIp;
  }
  if (!isProxyTrusted()) return 'unknown';

  return ctx.clientIp || 'unknown';
}
