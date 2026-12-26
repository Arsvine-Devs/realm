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

export function isProxyTrusted(): boolean {
  const configured = readEnv('TRUST_PROXY')?.toLowerCase();
  if (configured) {
    return configured === '1' || configured === 'true' || configured === 'yes';
  }
  // Never infer proxy trust from client-controllable HTTP headers. When TRUST_PROXY
  // is unset, trust forwarded headers only under Platform-provisioned runtimes where
  // Caddy overwrites X-Forwarded-For / X-Real-IP from the edge connecting IP.
  return Boolean(readEnv('ARS_RUNTIME_SOCKET') || readEnv('ARS_STATE_DIR'));
}

export function getClientAddress(request: Request): string {
  if (!isProxyTrusted()) return 'unknown';
  const ctx = readRequestContext(request.headers);
  return ctx.clientIp || 'unknown';
}
