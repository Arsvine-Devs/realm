import { NotProvisionedError } from '@arsvine/sdk/runtime';

import {
  DISABLED_VISITOR_STATS,
  type VisitorStatsCounts,
  type VisitorStatsResponse,
} from '@/features/visitor-stats/contracts';
import { enforceRateLimit } from '@/shared/lib/content/rate-limit';
import { getClientAddress, jsonResponse } from '@/shared/server/http';
import { getRuntimeClient } from '@/shared/server/runtime';

const VISITOR_RATE_LIMIT = 30;
const VISITOR_RATE_LIMIT_WINDOW_MS = 10 * 60_000;
const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' } as const;

function isNotProvisionedError(error: unknown): boolean {
  return (
    error instanceof NotProvisionedError ||
    (error instanceof Error && error.name === 'NotProvisionedError')
  );
}

function parseCounter(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`invalid visitor stats counter: ${field}`);
  }
  return value;
}

function disabledResponse(init: ResponseInit = {}): Response {
  return jsonResponse(DISABLED_VISITOR_STATS, {
    ...init,
    headers: {
      ...NO_STORE_HEADERS,
      ...init.headers,
    },
  });
}

async function readTelemetryCounts(): Promise<VisitorStatsCounts> {
  const summary = await getRuntimeClient().telemetry.summary();
  return {
    totalVisitors: parseCounter(summary?.totalVisitors, 'totalVisitors'),
    todayVisitors: parseCounter(summary?.todayVisitors, 'todayVisitors'),
  };
}

export default async function visitorStatsHandler(request: Request): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return disabledResponse({ status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  const clientAddress = getClientAddress(request);
  if (clientAddress !== 'unknown') {
    let limiter: Awaited<ReturnType<typeof enforceRateLimit>>;
    try {
      limiter = await enforceRateLimit(
        `visitor-stats:${clientAddress}`,
        VISITOR_RATE_LIMIT,
        VISITOR_RATE_LIMIT_WINDOW_MS,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      console.error('[visitor-stats] rate limit check failed:', message);
      return jsonResponse(
        { error: 'visitor_stats_unavailable' },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }

    if (!limiter.ok) {
      return disabledResponse({
        status: 429,
        headers: {
          'Retry-After': String(Math.max(1, Math.ceil(limiter.retryAfterMs / 1000))),
        },
      });
    }
  }

  let counts: VisitorStatsCounts;
  try {
    counts = await readTelemetryCounts();
  } catch (error) {
    if (isNotProvisionedError(error)) {
      return disabledResponse();
    }
    const message = error instanceof Error ? error.message : 'unknown error';
    console.error('[visitor-stats] telemetry summary failed:', message);
    return jsonResponse(
      { error: 'visitor_stats_unavailable' },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  return jsonResponse(
    {
      enabled: true,
      tracked: true,
      totalVisitors: counts.totalVisitors,
      todayVisitors: counts.todayVisitors,
    } satisfies VisitorStatsResponse,
    { headers: NO_STORE_HEADERS },
  );
}
