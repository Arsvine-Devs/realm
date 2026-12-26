import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { enforceRateLimitMock } = vi.hoisted(() => ({
  enforceRateLimitMock: vi.fn(),
}));

vi.mock('@/shared/lib/content/rate-limit', () => ({
  enforceRateLimit: enforceRateLimitMock,
}));

import handler from '@/shared/server/hitokotoHandler';

const ORIGINAL_RUNTIME_SOCKET = process.env.ARS_RUNTIME_SOCKET;
const ORIGINAL_RUNTIME_URL = process.env.ARS_RUNTIME_URL;
const ORIGINAL_STATE_DIR = process.env.ARS_STATE_DIR;

function request(headers: Record<string, string> = {}) {
  return new Request('https://arsvine.com/api/hitokoto', { headers });
}

beforeEach(() => {
  enforceRateLimitMock.mockReset().mockResolvedValue({ ok: true, remaining: 29, retryAfterMs: 0 });
  delete process.env.ARS_RUNTIME_URL;
  delete process.env.ARS_STATE_DIR;
  process.env.ARS_RUNTIME_SOCKET = '/run/arsvine-runtime/current/gateway.sock';
});

afterEach(() => {
  if (ORIGINAL_RUNTIME_SOCKET === undefined) delete process.env.ARS_RUNTIME_SOCKET;
  else process.env.ARS_RUNTIME_SOCKET = ORIGINAL_RUNTIME_SOCKET;
  if (ORIGINAL_RUNTIME_URL === undefined) delete process.env.ARS_RUNTIME_URL;
  else process.env.ARS_RUNTIME_URL = ORIGINAL_RUNTIME_URL;
  if (ORIGINAL_STATE_DIR === undefined) delete process.env.ARS_STATE_DIR;
  else process.env.ARS_STATE_DIR = ORIGINAL_STATE_DIR;
});

describe('/api/hitokoto', () => {
  it('keeps the upstream deadline active until the response body finishes', async () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal);
    const fetchMock = vi.fn((_url, { signal }: { signal: AbortSignal }) => {
      const response = {
        ok: true,
        json: () =>
          Promise.reject(
            signal === deadline.signal && deadline.signal.aborted
              ? deadline.signal.reason
              : new Error('unexpected signal'),
          ),
      };
      deadline.abort(new DOMException('Body deadline expired', 'TimeoutError'));
      return Promise.resolve(response);
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const response = await handler(request());
      expect(timeout).toHaveBeenCalledExactlyOnceWith(5000);
      expect(fetchMock).toHaveBeenCalledWith(expect.any(String), { signal: deadline.signal });
      expect(response.status).toBe(502);
    } finally {
      timeout.mockRestore();
      vi.unstubAllGlobals();
    }
  });
  it('rate-limits by client IP and returns the sentence on success', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ hitokoto: '  一言demo  ' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await handler(request({ 'X-Forwarded-For': '203.0.113.25' }));

    expect(enforceRateLimitMock).toHaveBeenCalledWith('hitokoto:203.0.113.25', 30, 600_000);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: '一言demo' });
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60');
  });

  it('returns 429 with Retry-After and skips the upstream call when limited', async () => {
    enforceRateLimitMock.mockResolvedValue({ ok: false, remaining: 0, retryAfterMs: 1_250 });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await handler(request({ 'X-Forwarded-For': '203.0.113.25' }));

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('2');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to the unknown bucket when proxy trust is off', async () => {
    delete process.env.ARS_RUNTIME_SOCKET;
    delete process.env.ARS_RUNTIME_URL;
    delete process.env.ARS_STATE_DIR;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ hitokoto: 'x' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await handler(request({ 'X-Forwarded-For': '203.0.113.25' }));

    expect(enforceRateLimitMock).toHaveBeenCalledWith('hitokoto:unknown', 30, 600_000);
  });

  it('clamps Retry-After to at least 1 second when retryAfterMs is 0', async () => {
    enforceRateLimitMock.mockResolvedValue({ ok: false, remaining: 0, retryAfterMs: 0 });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await handler(request({ 'X-Forwarded-For': '203.0.113.25' }));

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('1');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 503 JSON with private no-store when enforceRateLimit rejects', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    enforceRateLimitMock.mockRejectedValue(
      new Error('Runtime gateway POST /v1/ratelimit/check failed: 503'),
    );
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    try {
      const response = await handler(request({ 'X-Forwarded-For': '203.0.113.25' }));

      expect(response.status).toBe(503);
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await response.json()).toEqual({ error: 'rate_limit_unavailable' });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
