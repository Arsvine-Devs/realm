import { afterEach, describe, expect, it } from 'vitest';

import { getClientAddress, parseCookieHeader } from '@/shared/server/http';

const ORIGINAL_TRUST_PROXY = process.env.TRUST_PROXY;
const ORIGINAL_RUNTIME_SOCKET = process.env.ARS_RUNTIME_SOCKET;
const ORIGINAL_STATE_DIR = process.env.ARS_STATE_DIR;

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

afterEach(() => {
  restoreEnv('TRUST_PROXY', ORIGINAL_TRUST_PROXY);
  restoreEnv('ARS_RUNTIME_SOCKET', ORIGINAL_RUNTIME_SOCKET);
  restoreEnv('ARS_STATE_DIR', ORIGINAL_STATE_DIR);
});

describe('server HTTP helpers', () => {
  it('ignores forwarded client headers and spoofed X-Ars-Edge when TRUST_PROXY=0', () => {
    process.env.TRUST_PROXY = '0';
    process.env.ARS_RUNTIME_SOCKET = '/run/arsvine-runtime/current/gateway.sock';
    const request = new Request('https://arsvine.com/api/test', {
      headers: {
        'X-Ars-Edge': 'edge=cf;asn=13335;cc=US;h=HTTP/2;vb=false;vbc=',
        'X-Forwarded-For': '203.0.113.10, 10.0.0.1',
        'X-Real-IP': '203.0.113.11',
      },
    });
    expect(getClientAddress(request)).toBe('unknown');
  });

  it('uses the first forwarded address behind an explicitly trusted proxy', () => {
    process.env.TRUST_PROXY = '1';
    delete process.env.ARS_RUNTIME_SOCKET;
    delete process.env.ARS_STATE_DIR;
    const request = new Request('https://arsvine.com/api/test', {
      headers: { 'X-Forwarded-For': '203.0.113.10, 10.0.0.1', 'X-Real-IP': '203.0.113.11' },
    });
    expect(getClientAddress(request)).toBe('203.0.113.10');
  });

  it('ignores spoofed X-Ars-Edge when TRUST_PROXY and Platform runtime envs are unset', () => {
    delete process.env.TRUST_PROXY;
    delete process.env.ARS_RUNTIME_SOCKET;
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

  it('trusts forwarded headers when TRUST_PROXY is unset and ARS_RUNTIME_SOCKET is injected', () => {
    delete process.env.TRUST_PROXY;
    process.env.ARS_RUNTIME_SOCKET = '/run/arsvine-runtime/current/gateway.sock';
    const request = new Request('https://arsvine.com/api/test', {
      headers: {
        'X-Ars-Edge': 'edge=cf;asn=13335;cc=US;h=HTTP/2;vb=false;vbc=',
        'X-Forwarded-For': '198.51.100.24, 10.0.0.1',
      },
    });
    expect(getClientAddress(request)).toBe('198.51.100.24');
  });

  it('parses valid cookies and drops malformed encoded values', () => {
    expect(parseCookieHeader('one=hello%20world; two=value')).toEqual({
      one: 'hello world',
      two: 'value',
    });
    expect(parseCookieHeader('broken=%E0%A4%A; valid=yes')).toEqual({ valid: 'yes' });
  });
});
