import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import handler from '@/features/blog/server/protectedVerifyHandler';
import { verifyAccessGrant } from '@/shared/lib/content/access-grant';
import { setRuntimeClientForTest } from '@/shared/server/runtime';
import {
  createFakeRuntimeClient,
  type FakeRuntimeSpies,
} from '@/../tests/shared/fakeRuntimeClient';

const ORIGINAL_ARS_RUNTIME_SOCKET = process.env.ARS_RUNTIME_SOCKET;
const ORIGINAL_ARS_RUNTIME_URL = process.env.ARS_RUNTIME_URL;
const ORIGINAL_ARS_STATE_DIR = process.env.ARS_STATE_DIR;
const TEST_SECRET = 'protected-verify-test-secret';

let fakeRuntime: FakeRuntimeSpies;

function request(body: unknown, headers: Record<string, string> = {}) {
  return new Request('https://arsvine.com/api/protected-verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  delete process.env.ARS_RUNTIME_SOCKET;
  delete process.env.ARS_RUNTIME_URL;
  delete process.env.ARS_STATE_DIR;

  fakeRuntime = createFakeRuntimeClient({
    rateLimit: {
      check: async () => ({ allowed: true, remaining: 4, resetAt: Date.now() + 60_000 }),
    },
    totp: {
      verify: async () => ({ valid: true }),
    },
    secrets: {
      get: async () => TEST_SECRET,
    },
  });
  setRuntimeClientForTest(fakeRuntime.client);
});

afterEach(() => {
  vi.restoreAllMocks();
  setRuntimeClientForTest(null);
  if (ORIGINAL_ARS_RUNTIME_SOCKET === undefined) delete process.env.ARS_RUNTIME_SOCKET;
  else process.env.ARS_RUNTIME_SOCKET = ORIGINAL_ARS_RUNTIME_SOCKET;
  if (ORIGINAL_ARS_RUNTIME_URL === undefined) delete process.env.ARS_RUNTIME_URL;
  else process.env.ARS_RUNTIME_URL = ORIGINAL_ARS_RUNTIME_URL;
  if (ORIGINAL_ARS_STATE_DIR === undefined) delete process.env.ARS_STATE_DIR;
  else process.env.ARS_STATE_DIR = ORIGINAL_ARS_STATE_DIR;
});

describe('/api/protected-verify', () => {
  it('does not trust caller-provided forwarding headers by default and sets a signed cookie', async () => {
    const response = await handler(
      request(
        { group: 'friends', token: '123456', next: '/en/blog/private' },
        { 'X-Forwarded-For': '203.0.113.25' },
      ),
    );

    expect(response.status).toBe(200);
    expect(fakeRuntime.rateLimit.check).toHaveBeenNthCalledWith(
      1,
      'totp:ip:unknown:friends',
      5,
      60_000,
    );
    expect(fakeRuntime.rateLimit.check).toHaveBeenNthCalledWith(
      2,
      'totp:net:unknown:friends',
      12,
      60_000,
    );
    expect(fakeRuntime.rateLimit.check).toHaveBeenNthCalledWith(
      3,
      'totp:group:friends',
      20,
      300_000,
    );
    expect(fakeRuntime.totp.verify).toHaveBeenCalledWith('friends', '123456');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');

    const setCookie = response.headers.get('Set-Cookie') ?? '';
    const match = /^arsvine_post_access=([^;]+)/.exec(setCookie);
    expect(match?.[1]).toBeTruthy();
    expect(await verifyAccessGrant(match?.[1], 'friends')).toBe(true);
    expect(await response.json()).toEqual({ ok: true, redirectTo: '/en/blog/private' });
  });

  it('uses the trusted address when Platform runtime proxy trust is active', async () => {
    process.env.ARS_RUNTIME_SOCKET = '/run/arsvine-runtime/current/gateway.sock';
    await handler(
      request(
        { group: 'friends', token: '123456' },
        { 'X-Forwarded-For': '203.0.113.25, 10.0.0.1' },
      ),
    );

    expect(fakeRuntime.rateLimit.check).toHaveBeenNthCalledWith(
      1,
      'totp:ip:203.0.113.25:friends',
      5,
      60_000,
    );
    expect(fakeRuntime.rateLimit.check).toHaveBeenNthCalledWith(
      2,
      'totp:net:203.0.113.0/24:friends',
      12,
      60_000,
    );
    expect(fakeRuntime.rateLimit.check).toHaveBeenNthCalledWith(
      3,
      'totp:group:friends',
      20,
      300_000,
    );
  });

  it('buckets IPv6 and IPv4-mapped IPv6 addresses into /48 and /24 subnets and enforces subnet/group caps', async () => {
    process.env.ARS_RUNTIME_SOCKET = '/run/arsvine-runtime/current/gateway.sock';
    await handler(
      request(
        { group: 'friends', token: '123456' },
        { 'X-Forwarded-For': '2001:db8:abcd:1234::9' },
      ),
    );
    expect(fakeRuntime.rateLimit.check).toHaveBeenCalledWith(
      'totp:net:2001:db8:abcd::/48:friends',
      12,
      60_000,
    );

    fakeRuntime.rateLimit.check.mockClear();
    await handler(
      request({ group: 'friends', token: '123456' }, { 'X-Forwarded-For': '::ffff:198.51.100.42' }),
    );
    expect(fakeRuntime.rateLimit.check).toHaveBeenCalledWith(
      'totp:net:198.51.100.0/24:friends',
      12,
      60_000,
    );

    // Subnet limiter rejection stops before global group check and TOTP verify.
    fakeRuntime.rateLimit.check.mockClear();
    fakeRuntime.totp.verify.mockClear();
    fakeRuntime.rateLimit.check
      .mockResolvedValueOnce({ allowed: true, remaining: 4, resetAt: Date.now() + 60_000 })
      .mockResolvedValueOnce({ allowed: false, remaining: 0, resetAt: Date.now() + 5_000 });
    const subRes = await handler(
      request({ group: 'friends', token: '123456' }, { 'X-Forwarded-For': '198.51.100.43' }),
    );
    expect(subRes.status).toBe(429);
    expect(fakeRuntime.rateLimit.check).toHaveBeenCalledTimes(2);
    expect(fakeRuntime.totp.verify).not.toHaveBeenCalled();

    // Global group limiter rejection returns 429 across distinct subnets.
    fakeRuntime.rateLimit.check.mockClear();
    fakeRuntime.rateLimit.check
      .mockResolvedValueOnce({ allowed: true, remaining: 4, resetAt: Date.now() + 60_000 })
      .mockResolvedValueOnce({ allowed: true, remaining: 11, resetAt: Date.now() + 60_000 })
      .mockResolvedValueOnce({ allowed: false, remaining: 0, resetAt: Date.now() + 10_000 });
    const grpRes = await handler(
      request({ group: 'friends', token: '123456' }, { 'X-Forwarded-For': '203.0.113.99' }),
    );
    expect(grpRes.status).toBe(429);
    expect(fakeRuntime.rateLimit.check).toHaveBeenCalledTimes(3);
    expect(fakeRuntime.totp.verify).not.toHaveBeenCalled();
  });

  it('returns 429 with Retry-After when the limiter rejects an attempt', async () => {
    fakeRuntime.rateLimit.check.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetAt: Date.now() + 1_250,
    });
    const response = await handler(request({ group: 'friends', token: '123456' }));

    expect(response.status).toBe(429);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    expect(fakeRuntime.totp.verify).not.toHaveBeenCalled();
  });

  it('returns 429 with Retry-After clamped to at least 1 when resetAt is in the past', async () => {
    fakeRuntime.rateLimit.check.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetAt: Date.now() - 500,
    });
    const response = await handler(request({ group: 'friends', token: '123456' }));

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('1');
    expect(fakeRuntime.totp.verify).not.toHaveBeenCalled();
  });

  it('returns 401 when runtime.totp.verify reports valid: false', async () => {
    fakeRuntime.totp.verify.mockResolvedValueOnce({ valid: false });
    const response = await handler(request({ group: 'friends', token: '000000' }));

    expect(response.status).toBe(401);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toEqual({
      ok: false,
      error: { code: 'TOTP_INVALID', message: 'Token is invalid or expired.' },
    });
  });

  it('fails closed with 503 when runtime.totp.verify throws', async () => {
    fakeRuntime.totp.verify.mockRejectedValueOnce(
      new Error('Runtime gateway POST /v1/totp/verify failed: 503'),
    );
    const response = await handler(request({ group: 'friends', token: '123456' }));

    expect(response.status).toBe(503);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('fails closed with 503 when ACCESS_GRANT_SECRET resolution throws', async () => {
    fakeRuntime.secrets.get.mockRejectedValueOnce(
      new Error('Runtime gateway GET /v1/secrets/ACCESS_GRANT_SECRET failed: 503'),
    );
    const response = await handler(request({ group: 'friends', token: '123456' }));

    expect(response.status).toBe(503);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('fails closed with 503 when rateLimit.check throws a non-NotProvisionedError', async () => {
    fakeRuntime.rateLimit.check.mockRejectedValueOnce(
      new Error('Runtime gateway POST /v1/ratelimit/check failed: 500'),
    );
    const response = await handler(request({ group: 'friends', token: '123456' }));

    expect(response.status).toBe(503);
    expect(fakeRuntime.totp.verify).not.toHaveBeenCalled();
    expect(response.headers.get('Set-Cookie')).toBeNull();
  });

  it('rejects invalid group names and overlong tokens with 400 before calling rateLimit or totp', async () => {
    const invalidPayloads = [
      { group: '../admin', token: '123456' },
      { group: 'friends:extra', token: '123456' },
      { group: '-friends', token: '123456' },
      { group: 'a'.repeat(65), token: '123456' },
      { group: 'friends', token: '1'.repeat(17) },
    ];

    for (const payload of invalidPayloads) {
      const response = await handler(request(payload));
      expect(response.status).toBe(400);
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await response.json()).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION_FAILED' },
      });
    }

    expect(fakeRuntime.rateLimit.check).not.toHaveBeenCalled();
    expect(fakeRuntime.totp.verify).not.toHaveBeenCalled();
  });
});
