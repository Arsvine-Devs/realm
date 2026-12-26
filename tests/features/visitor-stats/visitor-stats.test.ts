import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotProvisionedError } from '@arsvine/sdk/runtime';

import * as visitorStatsRoute from '@/app/api/visitor-stats/route';
import visitorStatsHandler from '@/features/visitor-stats/server/visitorStats';
import { setRuntimeClientForTest } from '@/shared/server/runtime';
import { createFakeRuntimeClient, type FakeRuntimeSpies } from '../../shared/fakeRuntimeClient';

const ORIGINAL_TRUST_PROXY = process.env.TRUST_PROXY;
const ORIGINAL_RUNTIME_SOCKET = process.env.ARS_RUNTIME_SOCKET;
const ORIGINAL_RUNTIME_URL = process.env.ARS_RUNTIME_URL;
const ORIGINAL_STATE_DIR = process.env.ARS_STATE_DIR;

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

let fakeRuntime: FakeRuntimeSpies;

beforeEach(() => {
  delete process.env.TRUST_PROXY;
  delete process.env.ARS_RUNTIME_SOCKET;
  delete process.env.ARS_RUNTIME_URL;
  delete process.env.ARS_STATE_DIR;
  fakeRuntime = createFakeRuntimeClient();
  setRuntimeClientForTest(fakeRuntime.client);
});

afterEach(() => {
  setRuntimeClientForTest(null);
  restoreEnv('TRUST_PROXY', ORIGINAL_TRUST_PROXY);
  restoreEnv('ARS_RUNTIME_SOCKET', ORIGINAL_RUNTIME_SOCKET);
  restoreEnv('ARS_RUNTIME_URL', ORIGINAL_RUNTIME_URL);
  restoreEnv('ARS_STATE_DIR', ORIGINAL_STATE_DIR);
  vi.restoreAllMocks();
});

function getRequest(extraHeaders: Record<string, string> = {}): Request {
  return new Request('https://arsvine.com/api/visitor-stats', {
    method: 'GET',
    headers: {
      host: 'arsvine.com',
      ...extraHeaders,
    },
  });
}

describe('/api/visitor-stats route contract', () => {
  it('exposes a read-only GET handler and removes the legacy POST mutation route', () => {
    expect(typeof visitorStatsRoute.GET).toBe('function');
    expect('POST' in visitorStatsRoute).toBe(false);
  });

  it('returns runtime telemetry summary with private no-store and zero Set-Cookie', async () => {
    fakeRuntime.telemetry.summary.mockResolvedValueOnce({
      totalVisitors: 428,
      todayVisitors: 12,
      totalPvVerified: 1840,
      todayPvVerified: 39,
    });

    const response = await visitorStatsHandler(getRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      enabled: true,
      tracked: true,
      totalVisitors: 428,
      todayVisitors: 12,
    });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(fakeRuntime.telemetry.summary).toHaveBeenCalledTimes(1);
    expect(fakeRuntime.telemetry.record).not.toHaveBeenCalled();
  });

  it('accepts zero counters from runtime telemetry summary', async () => {
    fakeRuntime.telemetry.summary.mockResolvedValueOnce({
      totalVisitors: 420,
      todayVisitors: 0,
      totalPvVerified: 420,
      todayPvVerified: 0,
    });

    const response = await visitorStatsHandler(getRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      enabled: true,
      tracked: true,
      totalVisitors: 420,
      todayVisitors: 0,
    });
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('degrades gracefully when telemetry capability throws NotProvisionedError', async () => {
    fakeRuntime.telemetry.summary.mockRejectedValueOnce(new NotProvisionedError('telemetry'));

    const response = await visitorStatsHandler(getRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      enabled: false,
      tracked: false,
      totalVisitors: null,
      todayVisitors: null,
    });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('degrades gracefully when local dev runtime transport is unconfigured', async () => {
    setRuntimeClientForTest(null);

    const response = await visitorStatsHandler(getRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      enabled: false,
      tracked: false,
      totalVisitors: null,
      todayVisitors: null,
    });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('returns structured 503 without Set-Cookie on transient telemetry gateway failures', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    fakeRuntime.telemetry.summary.mockRejectedValueOnce(
      new Error('Runtime gateway GET /v1/telemetry/summary failed: 503'),
    );

    const response = await visitorStatsHandler(getRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'visitor_stats_unavailable' });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('returns structured 503 when telemetry counters are malformed or negative', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    fakeRuntime.telemetry.summary.mockResolvedValueOnce({
      totalVisitors: -1,
      todayVisitors: 4,
      totalPvVerified: 0,
      todayPvVerified: 0,
    });

    const response = await visitorStatsHandler(getRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'visitor_stats_unavailable' });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('rate-limits trusted proxy callers and clamps Retry-After to at least 1 second', async () => {
    process.env.ARS_RUNTIME_SOCKET = '/run/arsvine-runtime/current/gateway.sock';
    fakeRuntime.rateLimit.check.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetAt: Date.now() - 500,
    });

    const response = await visitorStatsHandler(
      getRequest({ 'X-Forwarded-For': '203.0.113.10, 10.0.0.1' }),
    );

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      enabled: false,
      tracked: false,
      totalVisitors: null,
      todayVisitors: null,
    });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('retry-after')).toBe('1');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(fakeRuntime.telemetry.summary).not.toHaveBeenCalled();
  });

  it('returns structured 503 with private no-store when rate-limit gateway rejects', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    process.env.ARS_RUNTIME_SOCKET = '/run/arsvine-runtime/current/gateway.sock';
    fakeRuntime.rateLimit.check.mockRejectedValueOnce(
      new Error('Runtime gateway POST /v1/ratelimit/check failed: 503'),
    );

    const response = await visitorStatsHandler(getRequest({ 'X-Forwarded-For': '203.0.113.10' }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'visitor_stats_unavailable' });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(fakeRuntime.telemetry.summary).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('rejects non-GET/HEAD requests with 405 without writing cookies or calling telemetry', async () => {
    const response = await visitorStatsHandler(
      new Request('https://arsvine.com/api/visitor-stats', { method: 'POST' }),
    );

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, HEAD');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(fakeRuntime.telemetry.summary).not.toHaveBeenCalled();
  });

  it('accepts HEAD requests for read-only route compatibility', async () => {
    fakeRuntime.telemetry.summary.mockResolvedValueOnce({
      totalVisitors: 10,
      todayVisitors: 2,
      totalPvVerified: 20,
      todayPvVerified: 4,
    });

    const response = await visitorStatsHandler(
      new Request('https://arsvine.com/api/visitor-stats', { method: 'HEAD' }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
