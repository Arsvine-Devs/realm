import { afterEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';

import { proxy } from '@/proxy';

const ORIGINAL_RUNTIME_SOCKET = process.env.ARS_RUNTIME_SOCKET;
const ORIGINAL_RUNTIME_URL = process.env.ARS_RUNTIME_URL;
const ORIGINAL_STATE_DIR = process.env.ARS_STATE_DIR;

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

afterEach(() => {
  restoreEnv('ARS_RUNTIME_SOCKET', ORIGINAL_RUNTIME_SOCKET);
  restoreEnv('ARS_RUNTIME_URL', ORIGINAL_RUNTIME_URL);
  restoreEnv('ARS_STATE_DIR', ORIGINAL_STATE_DIR);
});

describe('proxy bare-path redirect', () => {
  it('passes the route locale to the layout instead of the caller-provided header', () => {
    const response = proxy(
      new NextRequest('https://arsvine.com/zh-TW/content', {
        headers: { 'x-arsvine-locale': 'en' },
      }),
    );

    expect(response.headers.get('x-middleware-request-x-arsvine-locale')).toBe('zh-TW');
    expect(response.headers.has('x-arsvine-locale')).toBe(false);
  });

  it('returns a cache-safe locale redirect response', () => {
    const response = proxy(
      new NextRequest('https://arsvine.com/about', {
        headers: { 'Accept-Language': 'en-US,en;q=0.9' },
      }),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('Location')).toBe('https://arsvine.com/en/about');
    expect(response.headers.get('Vary')).toBe('Cookie, Accept-Language');
  });

  it('bypasses /_a/* platform carriers without issuing a locale redirect', () => {
    const challenge = proxy(new NextRequest('https://arsvine.com/_a/challenge'));
    expect(challenge.status).toBe(200);
    expect(challenge.headers.get('Location')).toBeNull();

    const mark = proxy(new NextRequest('https://arsvine.com/_a/mark.svg'));
    expect(mark.status).toBe(200);
    expect(mark.headers.get('Location')).toBeNull();

    const theme = proxy(new NextRequest('https://arsvine.com/_a/theme.css'));
    expect(theme.status).toBe(200);
    expect(theme.headers.get('Location')).toBeNull();
  });

  it('ignores spoofed X-Ars-Edge country when proxy is not trusted', () => {
    delete process.env.ARS_RUNTIME_SOCKET;
    delete process.env.ARS_RUNTIME_URL;
    delete process.env.ARS_STATE_DIR;
    const response = proxy(
      new NextRequest('https://arsvine.com/en', {
        headers: {
          'x-ars-edge': 'edge=eo;asn=45090;cc=CN;h=HTTP/2;vb=false;vbc=',
        },
      }),
    );

    expect(response.cookies.get('GEO_COUNTRY')).toBeUndefined();
  });

  it('reads visitor country from X-Ars-Edge behind trusted proxy and falls back to cf-ipcountry on XX', () => {
    process.env.ARS_RUNTIME_SOCKET = '/run/arsvine-runtime/current/gateway.sock';
    const eoResponse = proxy(
      new NextRequest('https://arsvine.com/en', {
        headers: {
          'x-ars-edge': 'edge=eo;asn=45090;cc=CN;h=HTTP/2;vb=false;vbc=',
        },
      }),
    );
    expect(eoResponse.cookies.get('GEO_COUNTRY')?.value).toBe('CN');

    const fallbackResponse = proxy(
      new NextRequest('https://arsvine.com/en', {
        headers: {
          'x-ars-edge': 'edge=cf;asn=13335;cc=XX;h=HTTP/2;vb=false;vbc=',
          'cf-ipcountry': 'JP',
        },
      }),
    );
    expect(fallbackResponse.cookies.get('GEO_COUNTRY')?.value).toBe('JP');
  });

  it('marks GEO_COUNTRY Secure on HTTPS or x-forwarded-proto=https requests and omits it on plain HTTP', () => {
    process.env.ARS_RUNTIME_SOCKET = '/run/arsvine-runtime/current/gateway.sock';
    const httpsRes = proxy(
      new NextRequest('https://arsvine.com/en', {
        headers: { 'x-ars-edge': 'edge=cf;asn=13335;cc=CN;h=HTTP/2;vb=false;vbc=' },
      }),
    );
    expect(httpsRes.headers.get('set-cookie')).toMatch(/GEO_COUNTRY=CN;.*Secure/i);

    const forwardedHttpsRes = proxy(
      new NextRequest('http://127.0.0.1:12008/en', {
        headers: {
          'x-forwarded-proto': 'https',
          'x-ars-edge': 'edge=cf;asn=13335;cc=US;h=HTTP/2;vb=false;vbc=',
        },
      }),
    );
    expect(forwardedHttpsRes.headers.get('set-cookie')).toMatch(/GEO_COUNTRY=US;.*Secure/i);

    const plainHttpRes = proxy(
      new NextRequest('http://localhost:3000/en', {
        headers: { 'x-ars-edge': 'edge=cf;asn=13335;cc=GB;h=HTTP/1.1;vb=false;vbc=' },
      }),
    );
    expect(plainHttpRes.headers.get('set-cookie')).toContain('GEO_COUNTRY=GB');
    expect(plainHttpRes.headers.get('set-cookie')).not.toMatch(/;\s*Secure\b/i);
  });
});
