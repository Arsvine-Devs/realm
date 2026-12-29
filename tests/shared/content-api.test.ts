import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ContentServiceError,
  fetchProtectedAsset,
  fetchPublishedBlogIndex,
  fetchPublishedPostEntry,
  fetchPublishedPostVariant,
  fetchPublishedTweetIndex,
  fetchPublishedTweetMonth,
} from '@/shared/lib/content/content-api';
import { setRuntimeClientForTest } from '@/shared/server/runtime';
import {
  createFakeRuntimeClient,
  type FakeRuntimeSpies,
} from '@/../tests/shared/fakeRuntimeClient';

let fakeRuntime: FakeRuntimeSpies;
let fetchSpy: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  fetchSpy = vi.fn<typeof fetch>(() => {
    throw new Error('Unexpected direct global fetch call');
  });
  vi.stubGlobal('fetch', fetchSpy);
  fakeRuntime = createFakeRuntimeClient();
  setRuntimeClientForTest(fakeRuntime.client);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setRuntimeClientForTest(null);
});

describe('published Content client via @arsvine/sdk/runtime', () => {
  it('reads blog index exclusively through runtime.content.listPosts', async () => {
    fakeRuntime.content.listPosts.mockResolvedValue({ posts: [] });

    await expect(fetchPublishedBlogIndex()).resolves.toEqual({ posts: [] });
    expect(fakeRuntime.content.listPosts).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reads a single post entry and maps runtime 404 errors to null', async () => {
    fakeRuntime.content.getPost.mockResolvedValueOnce({
      post: {
        slug: 'hello',
        date: '2026-06-01',
        updatedAt: '2026-06-01T00:00:00Z',
        tags: [],
        pinned: false,
        access: { mode: 'public' },
        availableLocales: ['en'],
      },
    });
    const entry = await fetchPublishedPostEntry('hello');
    expect(entry?.slug).toBe('hello');
    expect(fakeRuntime.content.getPost).toHaveBeenCalledWith('hello');

    fakeRuntime.content.getPost.mockRejectedValueOnce(
      new Error('Runtime gateway GET /v1/content/posts/missing failed: 404'),
    );
    await expect(fetchPublishedPostEntry('missing')).resolves.toBeNull();
  });

  it('reads public and protected post variants through runtime.content.getVariant and enforces group match', async () => {
    fakeRuntime.content.getVariant.mockResolvedValueOnce({
      variant: {
        slug: 'private-post',
        locale: 'zh-CN',
        access: { mode: 'totp', group: 'friends' },
        bodyMarkdown: '# private',
        assets: {},
      },
    });

    await expect(
      fetchPublishedPostVariant('private-post', 'zh-CN', { accessGroup: 'friends' }),
    ).resolves.toMatchObject({ bodyMarkdown: '# private' });
    expect(fakeRuntime.content.getVariant).toHaveBeenCalledWith('private-post', 'zh-CN', {
      accessGroup: 'friends',
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    fakeRuntime.content.getVariant.mockResolvedValueOnce({
      variant: {
        slug: 'private-post',
        locale: 'zh-CN',
        access: { mode: 'totp', group: 'friends' },
        bodyMarkdown: '# private',
        assets: {},
      },
    });
    await expect(fetchPublishedPostVariant('private-post', 'zh-CN')).rejects.toMatchObject<
      Partial<ContentServiceError>
    >({
      name: 'ContentServiceError',
      status: 403,
    });

    fakeRuntime.content.getVariant.mockRejectedValueOnce(
      new Error('Runtime gateway GET /v1/content/posts/missing/variants/en failed: 404'),
    );
    await expect(fetchPublishedPostVariant('missing', 'en')).rejects.toMatchObject<
      Partial<ContentServiceError>
    >({
      name: 'ContentServiceError',
      status: 404,
    });
  });

  it('streams protected assets through runtime.content.streamAsset with Range forwarding', async () => {
    const controller = new AbortController();
    fakeRuntime.content.streamAsset.mockResolvedValueOnce({
      status: 206,
      contentType: 'image/png',
      contentRange: 'bytes 0-2/21',
      body: Buffer.from([1, 2, 3]),
    });

    const asset = await fetchProtectedAsset('private-post', 'asset-1', {
      accessGroup: 'friends',
      range: 'bytes=0-2',
      signal: controller.signal,
    });
    expect(fakeRuntime.content.streamAsset).toHaveBeenCalledWith(
      'private-post',
      'asset-1',
      'bytes=0-2',
      { accessGroup: 'friends' },
    );
    expect(asset.status).toBe(206);
    expect(asset.contentRange).toBe('bytes 0-2/21');
    expect(Array.from(asset.body)).toEqual([1, 2, 3]);

    controller.abort(new DOMException('Aborted', 'AbortError'));
    await expect(
      fetchProtectedAsset('private-post', 'asset-1', { range: null, signal: controller.signal }),
    ).rejects.toThrow();
  });

  it('reads tweet index and months via runtime.content and maps 404 month to empty array', async () => {
    fakeRuntime.content.listTweetMonths.mockResolvedValueOnce({
      months: [{ month: '2026-07', count: 2, updatedAt: '2026-07-01T00:00:00Z' }],
    });
    await expect(fetchPublishedTweetIndex()).resolves.toEqual({
      months: [{ month: '2026-07', count: 2, updatedAt: '2026-07-01T00:00:00Z' }],
    });

    fakeRuntime.content.getTweetMonth.mockResolvedValueOnce({
      month: '2026-07',
      tweets: [{ id: '1' }],
    });
    await expect(fetchPublishedTweetMonth('2026-07')).resolves.toEqual({
      month: '2026-07',
      tweets: [{ id: '1' }],
    });

    fakeRuntime.content.getTweetMonth.mockRejectedValueOnce(
      new Error('Runtime gateway GET /v1/content/tweets/months/2020-01 failed: 404'),
    );
    await expect(fetchPublishedTweetMonth('2020-01')).resolves.toEqual({
      month: '2020-01',
      tweets: [],
    });
  });

  it('rejects malformed tweet index and month payloads with 502 ContentServiceError', async () => {
    fakeRuntime.content.listTweetMonths.mockResolvedValueOnce({});
    await expect(fetchPublishedTweetIndex()).rejects.toMatchObject<Partial<ContentServiceError>>({
      name: 'ContentServiceError',
      status: 502,
    });

    fakeRuntime.content.listTweetMonths.mockResolvedValueOnce({ months: 'not-an-array' });
    await expect(fetchPublishedTweetIndex()).rejects.toMatchObject<Partial<ContentServiceError>>({
      name: 'ContentServiceError',
      status: 502,
    });

    fakeRuntime.content.getTweetMonth.mockResolvedValueOnce({ month: '2026-07' });
    await expect(fetchPublishedTweetMonth('2026-07')).rejects.toMatchObject<
      Partial<ContentServiceError>
    >({
      name: 'ContentServiceError',
      status: 502,
    });

    fakeRuntime.content.getTweetMonth.mockResolvedValueOnce({
      month: '2026-07',
      tweets: { bad: true },
    });
    await expect(fetchPublishedTweetMonth('2026-07')).rejects.toMatchObject<
      Partial<ContentServiceError>
    >({
      name: 'ContentServiceError',
      status: 502,
    });
  });
});
