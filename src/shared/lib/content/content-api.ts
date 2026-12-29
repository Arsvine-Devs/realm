import type { PrivateAssetStreamResult } from '@arsvine/sdk/runtime';

import { getRuntimeClient } from '@/shared/server/runtime';
import type { ContentBlogIndex, ContentBlogIndexItem, ContentTweetIndexItem } from './types';

export class ContentServiceError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
    readonly contentRange?: string,
  ) {
    super(message);
    this.name = 'ContentServiceError';
  }
}

export type PublishedAsset = { url: string } | { private: true };

export type PublishedPostVariant = {
  slug: string;
  locale: string;
  title?: string;
  excerpt?: string;
  tags?: string[];
  date?: string;
  updatedAt?: string;
  originLocale?: string;
  access?: { mode: 'public' | 'totp'; group?: string };
  bodyMarkdown: string;
  assets: Record<string, PublishedAsset>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractGatewayStatus(error: unknown): number | undefined {
  if (error instanceof ContentServiceError) return error.status;
  if (isRecord(error) && typeof error.status === 'number') {
    return error.status;
  }
  if (error instanceof Error) {
    const match = /\bfailed:\s*(\d{3})\b/.exec(error.message);
    if (match) return Number(match[1]);
  }
  return undefined;
}

function toContentServiceError(error: unknown): ContentServiceError {
  if (error instanceof ContentServiceError) return error;
  const message = error instanceof Error ? error.message : 'Content runtime request failed.';
  const status = extractGatewayStatus(error);
  const contentRange =
    isRecord(error) && typeof error.contentRange === 'string' ? error.contentRange : undefined;
  return new ContentServiceError(message, status, undefined, contentRange);
}

export async function fetchPublishedBlogIndex(): Promise<ContentBlogIndex> {
  try {
    const data = await getRuntimeClient().content.listPosts();
    if (!isRecord(data) || !Array.isArray(data.posts)) {
      throw new ContentServiceError('Published blog index is invalid.', 502);
    }
    return data as unknown as ContentBlogIndex;
  } catch (error) {
    throw toContentServiceError(error);
  }
}

export async function fetchPublishedPostEntry(slug: string): Promise<ContentBlogIndexItem | null> {
  try {
    const data = await getRuntimeClient().content.getPost(slug);
    if (isRecord(data) && isRecord(data.post)) {
      return data.post as unknown as ContentBlogIndexItem;
    }
    if (isRecord(data) && typeof data.slug === 'string' && isRecord(data.access)) {
      return data as unknown as ContentBlogIndexItem;
    }
    throw new ContentServiceError('Published post entry is invalid.', 502);
  } catch (error) {
    const normalized = toContentServiceError(error);
    if (normalized.status === 404) return null;
    throw normalized;
  }
}

export async function fetchPublishedPostVariant(
  slug: string,
  locale: string,
  options: { accessGroup?: string } = {},
): Promise<PublishedPostVariant> {
  try {
    const data = await getRuntimeClient().content.getVariant(
      slug,
      locale,
      options.accessGroup ? { accessGroup: options.accessGroup } : undefined,
    );
    const candidate = isRecord(data) && isRecord(data.variant) ? data.variant : data;
    if (
      !isRecord(candidate) ||
      typeof candidate.bodyMarkdown !== 'string' ||
      !isRecord(candidate.assets)
    ) {
      throw new ContentServiceError('Published content variant is invalid.', 502);
    }
    const variant = candidate as unknown as PublishedPostVariant;
    if (
      variant.access?.mode === 'totp' &&
      (!options.accessGroup || variant.access.group !== options.accessGroup)
    ) {
      throw new ContentServiceError('Access grant required.', 403, 'FORBIDDEN');
    }
    return variant;
  } catch (error) {
    throw toContentServiceError(error);
  }
}

export async function fetchProtectedAsset(
  slug: string,
  id: string,
  options: { accessGroup?: string; range?: string | null; signal?: AbortSignal } = {},
): Promise<PrivateAssetStreamResult> {
  options.signal?.throwIfAborted();
  try {
    return await getRuntimeClient().content.streamAsset(
      slug,
      id,
      options.range ?? undefined,
      options.accessGroup ? { accessGroup: options.accessGroup } : undefined,
    );
  } catch (error) {
    throw toContentServiceError(error);
  }
}

export async function fetchPublishedTweetIndex(): Promise<{ months: ContentTweetIndexItem[] }> {
  try {
    const data = await getRuntimeClient().content.listTweetMonths();
    if (!isRecord(data) || !Array.isArray(data.months)) {
      throw new ContentServiceError('Published tweet index is invalid.', 502);
    }
    return data as unknown as { months: ContentTweetIndexItem[] };
  } catch (error) {
    throw toContentServiceError(error);
  }
}

export async function fetchPublishedTweetMonth(
  month: string,
): Promise<{ month: string; tweets: unknown[] }> {
  try {
    const data = await getRuntimeClient().content.getTweetMonth(month);
    if (!isRecord(data) || !Array.isArray(data.tweets)) {
      throw new ContentServiceError('Published tweet month is invalid.', 502);
    }
    return data as unknown as { month: string; tweets: unknown[] };
  } catch (error) {
    const normalized = toContentServiceError(error);
    if (normalized.status === 404) return { month, tweets: [] };
    throw normalized;
  }
}
