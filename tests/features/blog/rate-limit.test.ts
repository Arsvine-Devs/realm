import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotProvisionedError } from '@arsvine/sdk/runtime';

import { enforceRateLimit } from '@/shared/lib/content/rate-limit';
import { setRuntimeClientForTest } from '@/shared/server/runtime';
import { createFakeRuntimeClient } from '@/../tests/shared/fakeRuntimeClient';

beforeEach(() => {
  setRuntimeClientForTest(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  setRuntimeClientForTest(null);
});

describe('enforceRateLimit — Platform runtime gateway path', () => {
  it('delegates to runtime.rateLimit.check and maps allowed/remaining/retryAfterMs', async () => {
    vi.useFakeTimers();
    const now = new Date('2030-01-01T00:00:00.000Z').getTime();
    vi.setSystemTime(now);

    const fake = createFakeRuntimeClient({
      rateLimit: {
        check: async () => ({
          allowed: true,
          remaining: 4,
          resetAt: now + 60_000,
        }),
      },
    });
    setRuntimeClientForTest(fake.client);

    const allowed = await enforceRateLimit('totp:203.0.113.1:friends', 5, 60_000);
    expect(fake.rateLimit.check).toHaveBeenCalledWith('totp:203.0.113.1:friends', 5, 60_000);
    expect(allowed).toEqual({
      ok: true,
      remaining: 4,
      retryAfterMs: 60_000,
    });

    fake.rateLimit.check.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetAt: now + 12_500,
    });
    const blocked = await enforceRateLimit('totp:203.0.113.1:friends', 5, 60_000);
    expect(blocked).toEqual({
      ok: false,
      remaining: 0,
      retryAfterMs: 12_500,
    });
  });

  it('propagates non-NotProvisionedError runtime gateway failures instead of failing open', async () => {
    const fake = createFakeRuntimeClient({
      rateLimit: {
        check: async () => {
          throw new Error('Runtime gateway POST /v1/ratelimit/check failed: 503');
        },
      },
    });
    setRuntimeClientForTest(fake.client);

    await expect(enforceRateLimit('totp:1.2.3.4:friends', 5, 60_000)).rejects.toThrow(/503/);
  });
});

describe('enforceRateLimit — bounded local sliding-window fallback on NotProvisionedError', () => {
  beforeEach(() => {
    const fake = createFakeRuntimeClient({
      rateLimit: {
        check: async () => {
          throw new NotProvisionedError('rateLimit');
        },
      },
    });
    setRuntimeClientForTest(fake.client);
  });

  it('allows up to limit then blocks subsequent requests until window slides', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));

    const key = 'totp:1.2.3.4:local-a';
    for (let i = 0; i < 5; i += 1) {
      const result = await enforceRateLimit(key, 5, 60_000);
      expect(result.ok).toBe(true);
      expect(result.remaining).toBe(4 - i);
    }

    const blocked = await enforceRateLimit(key, 5, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBe(60_000);

    vi.advanceTimersByTime(60_001);
    const afterWindow = await enforceRateLimit(key, 5, 60_000);
    expect(afterWindow.ok).toBe(true);
    expect(afterWindow.remaining).toBe(4);
  });

  it('uses independent sliding-window buckets per key', async () => {
    for (let i = 0; i < 3; i += 1) {
      await enforceRateLimit('totp:1.1.1.1:a', 3, 60_000);
    }
    expect((await enforceRateLimit('totp:1.1.1.1:a', 3, 60_000)).ok).toBe(false);
    expect((await enforceRateLimit('totp:1.1.1.1:b', 3, 60_000)).ok).toBe(true);
  });

  it('slides out individual expired hits rather than waiting for the last hit', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));

    const key = 'totp:slide:1';
    expect((await enforceRateLimit(key, 2, 10_000)).ok).toBe(true);
    vi.advanceTimersByTime(6_000);
    expect((await enforceRateLimit(key, 2, 10_000)).ok).toBe(true);

    const blocked = await enforceRateLimit(key, 2, 10_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBe(4_000);

    vi.advanceTimersByTime(4_001);
    const allowedAgain = await enforceRateLimit(key, 2, 10_000);
    expect(allowedAgain.ok).toBe(true);
    expect(allowedAgain.remaining).toBe(0);
  });

  it('prunes expired buckets and caps local bucket cardinality', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00.000Z'));
    const deleteSpy = vi.spyOn(Map.prototype, 'delete');

    await enforceRateLimit('totp:expired:1', 5, 1_000);
    vi.advanceTimersByTime(61_000);
    await enforceRateLimit('totp:active:1', 5, 60_000);

    expect(deleteSpy).toHaveBeenCalledWith('totp:expired:1');

    deleteSpy.mockClear();
    for (let i = 0; i < 2050; i += 1) {
      await enforceRateLimit(`totp:flood:${i}`, 5, 60_000);
    }
    expect(deleteSpy).toHaveBeenCalledWith('totp:active:1');
  });
});
