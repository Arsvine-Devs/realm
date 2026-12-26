import { NotProvisionedError } from '@arsvine/sdk/runtime';

import { getRuntimeClient, getRuntimeClientGeneration } from '@/shared/server/runtime';

type LocalBucket = {
  hits: number[];
  expiresAt: number;
};

type LimiterDecision = {
  ok: boolean;
  remaining: number;
  retryAfterMs: number;
};

const MAX_LOCAL_BUCKETS = 2048;
const LOCAL_CLEANUP_INTERVAL_MS = 60_000;

const localBuckets = new Map<string, LocalBucket>();
let localBucketGeneration = -1;
let nextLocalCleanupAt = 0;

function isNotProvisionedError(error: unknown): boolean {
  return (
    error instanceof NotProvisionedError ||
    (error instanceof Error && error.name === 'NotProvisionedError')
  );
}

function pruneExpiredLocalBuckets(now: number) {
  for (const [bucketKey, bucket] of localBuckets) {
    if (bucket.expiresAt <= now) {
      localBuckets.delete(bucketKey);
    }
  }
}

function localSlidingWindowEnforce(key: string, limit: number, windowMs: number): LimiterDecision {
  const generation = getRuntimeClientGeneration();
  if (localBucketGeneration !== generation) {
    localBuckets.clear();
    nextLocalCleanupAt = 0;
    localBucketGeneration = generation;
  }

  const now = Date.now();
  if (now >= nextLocalCleanupAt) {
    pruneExpiredLocalBuckets(now);
    nextLocalCleanupAt = now + LOCAL_CLEANUP_INTERVAL_MS;
  }

  const cutoff = now - windowMs;
  const existing = localBuckets.get(key);
  const activeHits = existing ? existing.hits.filter((timestamp) => timestamp > cutoff) : [];

  if (activeHits.length >= limit) {
    const oldestHit = activeHits[0] ?? now;
    const newestHit = activeHits[activeHits.length - 1] ?? now;
    if (activeHits.length > 0) {
      localBuckets.delete(key);
      localBuckets.set(key, { hits: activeHits, expiresAt: newestHit + windowMs });
    }
    return {
      ok: false,
      remaining: 0,
      retryAfterMs: Math.max(0, oldestHit + windowMs - now),
    };
  }

  if (!existing && localBuckets.size >= MAX_LOCAL_BUCKETS) {
    pruneExpiredLocalBuckets(now);
    if (localBuckets.size >= MAX_LOCAL_BUCKETS) {
      const oldestKey = localBuckets.keys().next().value;
      if (oldestKey !== undefined) {
        localBuckets.delete(oldestKey);
      }
    }
  }

  activeHits.push(now);
  const oldestHit = activeHits[0] ?? now;
  localBuckets.delete(key);
  localBuckets.set(key, { hits: activeHits, expiresAt: now + windowMs });

  return {
    ok: true,
    remaining: Math.max(0, limit - activeHits.length),
    retryAfterMs: Math.max(0, oldestHit + windowMs - now),
  };
}

export async function enforceRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<LimiterDecision> {
  try {
    const result = await getRuntimeClient().rateLimit.check(key, limit, windowMs);
    return {
      ok: result.allowed,
      remaining: Math.max(0, result.remaining),
      retryAfterMs: Math.max(0, result.resetAt - Date.now()),
    };
  } catch (error) {
    if (isNotProvisionedError(error)) {
      return localSlidingWindowEnforce(key, limit, windowMs);
    }
    throw error;
  }
}
