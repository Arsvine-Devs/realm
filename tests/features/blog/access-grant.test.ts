import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createAccessGrant,
  createAccessGrantCookie,
  createClearedAccessGrantCookie,
  getAccessGrantCookieName,
  hasValidAccessGrant,
  verifyAccessGrant,
} from '@/shared/lib/content/access-grant';
import { setRuntimeClientForTest } from '@/shared/server/runtime';
import {
  createFakeRuntimeClient,
  type FakeRuntimeSpies,
} from '@/../tests/shared/fakeRuntimeClient';

const TEST_SECRET = 'test-access-grant-secret-do-not-use-in-prod';

let fakeRuntime: FakeRuntimeSpies;

beforeEach(() => {
  fakeRuntime = createFakeRuntimeClient({
    secrets: {
      get: async (name) => {
        if (name === 'ACCESS_GRANT_SECRET') return TEST_SECRET;
        throw new Error(`Unexpected secret: ${name}`);
      },
    },
  });
  setRuntimeClientForTest(fakeRuntime.client);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  setRuntimeClientForTest(null);
});

describe('createAccessGrant / verifyAccessGrant', () => {
  it('signs a valid grant for the matching group using runtime.secrets.get', async () => {
    const token = await createAccessGrant('friends-a');
    expect(await verifyAccessGrant(token, 'friends-a')).toBe(true);
    expect(fakeRuntime.secrets.get).toHaveBeenCalledWith('ACCESS_GRANT_SECRET');
  });

  it('caches ACCESS_GRANT_SECRET in memory for 5 minutes and clears on client reset', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));

    const token = await createAccessGrant('friends-a');
    expect(await verifyAccessGrant(token, 'friends-a')).toBe(true);
    expect(fakeRuntime.secrets.get).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(4 * 60 * 1000);
    expect(await verifyAccessGrant(token, 'friends-a')).toBe(true);
    expect(fakeRuntime.secrets.get).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60 * 1000 + 1);
    expect(await verifyAccessGrant(token, 'friends-a')).toBe(true);
    expect(fakeRuntime.secrets.get).toHaveBeenCalledTimes(2);

    setRuntimeClientForTest(fakeRuntime.client);
    expect(await verifyAccessGrant(token, 'friends-a')).toBe(true);
    expect(fakeRuntime.secrets.get).toHaveBeenCalledTimes(3);
  });

  it('rejects a grant when the group does not match', async () => {
    const token = await createAccessGrant('friends-a');
    expect(await verifyAccessGrant(token, 'friends-b')).toBe(false);
  });

  it('rejects a grant when the cookie value is missing without touching runtime secrets', async () => {
    expect(await verifyAccessGrant(undefined, 'friends-a')).toBe(false);
    expect(await verifyAccessGrant('', 'friends-a')).toBe(false);
    expect(fakeRuntime.secrets.get).not.toHaveBeenCalled();
  });

  it('rejects an expired grant', async () => {
    const token = await createAccessGrant('friends-a', -1);
    expect(await verifyAccessGrant(token, 'friends-a')).toBe(false);
  });

  it('rejects a tampered signature', async () => {
    const token = await createAccessGrant('friends-a');
    const tampered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
    expect(await verifyAccessGrant(tampered, 'friends-a')).toBe(false);
  });

  it('rejects a tampered payload (group swapped)', async () => {
    const original = await createAccessGrant('friends-a');
    const decoded = JSON.parse(Buffer.from(original, 'base64url').toString('utf8'));
    const tampered = Buffer.from(
      JSON.stringify({ ...decoded, group: 'friends-b' }),
      'utf8',
    ).toString('base64url');
    expect(await verifyAccessGrant(tampered, 'friends-a')).toBe(false);
    expect(await verifyAccessGrant(tampered, 'friends-b')).toBe(false);
  });

  it('rejects corrupted base64url and malformed payloads', async () => {
    expect(await verifyAccessGrant('!!!not-base64!!!', 'friends-a')).toBe(false);

    const malformed = Buffer.from(JSON.stringify({ group: 'friends-a' }), 'utf8').toString(
      'base64url',
    );
    expect(await verifyAccessGrant(malformed, 'friends-a')).toBe(false);

    const wrong = Buffer.from(
      JSON.stringify({ group: 'friends-a', exp: Date.now() + 60_000, sig: 12345 }),
      'utf8',
    ).toString('base64url');
    expect(await verifyAccessGrant(wrong, 'friends-a')).toBe(false);
  });

  it('fails closed when ACCESS_GRANT_SECRET cannot be resolved', async () => {
    const token = await createAccessGrant('friends-a');

    const failing = createFakeRuntimeClient({
      secrets: {
        get: async () => {
          throw new Error('Runtime gateway GET /v1/secrets/ACCESS_GRANT_SECRET failed: 503');
        },
      },
    });
    setRuntimeClientForTest(failing.client);

    await expect(createAccessGrant('friends-a')).rejects.toThrow(/503/);
    await expect(createAccessGrantCookie('friends-a')).rejects.toThrow(/503/);
    expect(await verifyAccessGrant(token, 'friends-a')).toBe(false);
  });

  it('rejects when runtime.secrets.get returns an empty secret', async () => {
    const empty = createFakeRuntimeClient({
      secrets: { get: async () => '   ' },
    });
    setRuntimeClientForTest(empty.client);

    await expect(createAccessGrant('friends-a')).rejects.toThrow(/ACCESS_GRANT_SECRET/);
  });

  it('rejects a grant signed with a different secret after rotation', async () => {
    const token = await createAccessGrant('friends-a');

    const rotated = createFakeRuntimeClient({
      secrets: { get: async () => 'rotated-secret' },
    });
    setRuntimeClientForTest(rotated.client);
    expect(await verifyAccessGrant(token, 'friends-a')).toBe(false);

    setRuntimeClientForTest(fakeRuntime.client);
    expect(await verifyAccessGrant(token, 'friends-a')).toBe(true);
  });
});

describe('hasValidAccessGrant', () => {
  it('reads the grant from the cookies bag', async () => {
    const token = await createAccessGrant('friends-a');
    expect(
      await hasValidAccessGrant({ cookies: { arsvine_post_access: token } }, 'friends-a'),
    ).toBe(true);
  });

  it('returns false when the cookie is absent', async () => {
    expect(await hasValidAccessGrant({ cookies: {} }, 'friends-a')).toBe(false);
  });

  it('exposes a stable cookie name', () => {
    expect(getAccessGrantCookieName()).toBe('arsvine_post_access');
  });
});

describe('access grant cookie serialization', () => {
  it('builds a cookie with HttpOnly, SameSite=Lax, Path=/', async () => {
    const cookie = await createAccessGrantCookie('friends-a', 60_000);
    expect(cookie).toMatch(/^arsvine_post_access=/);
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=60');
  });

  it('omits Secure in non-production', async () => {
    const previous = process.env['NODE_ENV'];
    (process.env as Record<string, string | undefined>)['NODE_ENV'] = 'development';
    try {
      expect(await createAccessGrantCookie('friends-a')).not.toContain('Secure');
    } finally {
      (process.env as Record<string, string | undefined>)['NODE_ENV'] = previous;
    }
  });

  it('emits Secure in production', async () => {
    const previous = process.env['NODE_ENV'];
    (process.env as Record<string, string | undefined>)['NODE_ENV'] = 'production';
    try {
      expect(await createAccessGrantCookie('friends-a')).toContain('Secure');
    } finally {
      (process.env as Record<string, string | undefined>)['NODE_ENV'] = previous;
    }
  });

  it('builds an expired cookie for logout', () => {
    const cookie = createClearedAccessGrantCookie();
    expect(cookie).toContain('arsvine_post_access=');
    expect(cookie).toContain('Max-Age=0');
  });
});
