import { afterEach, describe, expect, it } from 'vitest';

import { getClientAddress, parseCookieHeader } from '@/shared/server/http';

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

describe('server HTTP helpers', () => {
  it('ignores spoofed X-Ars-Edge and forwarded headers when Platform runtime envs are unset', () => {
    delete process.env.ARS_RUNTIME_SOCKET;
    delete process.env.ARS_RUNTIME_URL;
    delete process.env.ARS_STATE_DIR;
    const request = new Request('https://arsvine.com/api/test', {
      headers: {
        'X-Ars-Edge': 'edge=cf;asn=13335;cc=US;h=HTTP/2;vb=false;vbc=',
        'X-Forwarded-For': '198.51.100.24, 10.0.0.1',
        'X-Real-IP': '203.0.113.11',
      },
    });
    expect(getClientAddress(request)).toBe('unknown');
  });

  it('trusts forwarded headers when ARS_RUNTIME_SOCKET is injected', () => {
    process.env.ARS_RUNTIME_SOCKET = '/run/arsvine-runtime/current/gateway.sock';
    delete process.env.ARS_RUNTIME_URL;
    delete process.env.ARS_STATE_DIR;
    const request = new Request('https://arsvine.com/api/test', {
      headers: {
        'X-Ars-Edge': 'edge=cf;asn=13335;cc=US;h=HTTP/2;vb=false;vbc=',
        'X-Forwarded-For': '198.51.100.24, 10.0.0.1',
      },
    });
    expect(getClientAddress(request)).toBe('198.51.100.24');
  });

  it('trusts forwarded headers when ARS_RUNTIME_URL or ARS_STATE_DIR is injected', () => {
    delete process.env.ARS_RUNTIME_SOCKET;
    process.env.ARS_RUNTIME_URL = 'http://127.0.0.1:4100';
    delete process.env.ARS_STATE_DIR;
    const urlRequest = new Request('https://arsvine.com/api/test', {
      headers: { 'X-Forwarded-For': '203.0.113.10, 10.0.0.1', 'X-Real-IP': '203.0.113.11' },
    });
    expect(getClientAddress(urlRequest)).toBe('203.0.113.10');

    delete process.env.ARS_RUNTIME_URL;
    process.env.ARS_STATE_DIR = '/var/lib/arsvine-web/state/realm-production';
    const stateRequest = new Request('https://arsvine.com/api/test', {
      headers: { 'X-Real-IP': '203.0.113.11' },
    });
    expect(getClientAddress(stateRequest)).toBe('203.0.113.11');
  });

  it('parses valid cookies and drops malformed encoded values', () => {
    expect(parseCookieHeader('one=hello%20world; two=value')).toEqual({
      one: 'hello world',
      two: 'value',
    });
    expect(parseCookieHeader('broken=%E0%A4%A; valid=yes')).toEqual({ valid: 'yes' });
  });
});
