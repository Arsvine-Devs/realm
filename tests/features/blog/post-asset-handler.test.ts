import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/post-asset/[slug]/[id]/route';
import { createAccessGrant } from '@/shared/lib/content/access-grant';
import { setRuntimeClientForTest } from '@/shared/server/runtime';
import {
  createFakeRuntimeClient,
  type FakeRuntimeSpies,
} from '@/../tests/shared/fakeRuntimeClient';

const TEST_SECRET = 'post-asset-test-secret';
const id = '11111111-2222-4333-a444-555555555555';
const slug = 'private-post';
const path = `https://arsvine.com/api/post-asset/${slug}/${id}`;
const context = { params: Promise.resolve({ slug, id }) };

let fakeRuntime: FakeRuntimeSpies;

beforeEach(() => {
  fakeRuntime = createFakeRuntimeClient({
    secrets: { get: async () => TEST_SECRET },
    content: {
      getPost: async () => ({
        post: {
          slug,
          date: '2026-06-08',
          updatedAt: '2026-06-08T00:00:00Z',
          tags: [],
          pinned: false,
          access: { mode: 'totp', group: 'readers' },
          availableLocales: ['en'],
        },
      }),
    },
  });
  setRuntimeClientForTest(fakeRuntime.client);
});

afterEach(() => {
  vi.unstubAllGlobals();
  setRuntimeClientForTest(null);
});

describe('protected post media', () => {
  it('returns 403 without a valid arsvine_post_access cookie before streaming', async () => {
    const response = await GET(new Request(path), context);
    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Vary')).toBe('Cookie');
    expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
    expect(fakeRuntime.content.streamAsset).not.toHaveBeenCalled();
  });

  it('fails closed with 403 when ACCESS_GRANT_SECRET resolution fails', async () => {
    const token = await createAccessGrant('readers');
    const failing = createFakeRuntimeClient({
      secrets: {
        get: async () => {
          throw new Error('Runtime gateway GET /v1/secrets/ACCESS_GRANT_SECRET failed: 503');
        },
      },
      content: {
        getPost: fakeRuntime.content.getPost,
      },
    });
    setRuntimeClientForTest(failing.client);

    const response = await GET(
      new Request(path, { headers: { Cookie: `arsvine_post_access=${token}` } }),
      context,
    );
    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
    expect(failing.content.streamAsset).not.toHaveBeenCalled();
  });

  it('streams a full 200 asset with security headers when authorized', async () => {
    const token = await createAccessGrant('readers');
    fakeRuntime.content.streamAsset.mockResolvedValue({
      status: 200,
      contentType: 'image/webp',
      body: Buffer.from([10, 20, 30, 40]),
    });

    const response = await GET(
      new Request(path, { headers: { Cookie: `arsvine_post_access=${token}` } }),
      context,
    );
    expect(fakeRuntime.content.streamAsset).toHaveBeenCalledWith(slug, id, undefined, {
      accessGroup: 'readers',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    expect(response.headers.get('Content-Length')).toBe('4');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([10, 20, 30, 40]));
  });

  it('forwards Range and preserves 206 partial response headers', async () => {
    const token = await createAccessGrant('readers');
    fakeRuntime.content.streamAsset.mockResolvedValue({
      status: 206,
      contentType: 'image/png',
      contentRange: 'bytes 0-2/21',
      body: Buffer.from([1, 2, 3]),
    });

    const request = new Request(path, {
      headers: { Range: 'bytes=0-2', Cookie: `arsvine_post_access=${token}` },
    });
    const response = await GET(request, context);
    expect(fakeRuntime.content.streamAsset).toHaveBeenCalledWith(slug, id, 'bytes=0-2', {
      accessGroup: 'readers',
    });
    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(response.headers.get('Content-Range')).toBe('bytes 0-2/21');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('retains 416 range metadata without relaying an upstream error body', async () => {
    const token = await createAccessGrant('readers');
    fakeRuntime.content.streamAsset.mockResolvedValueOnce({
      status: 416,
      contentType: 'text/plain',
      contentRange: 'bytes */21',
      body: Buffer.from('internal details'),
    });
    const response = await GET(
      new Request(path, {
        headers: { Range: 'bytes=22-', Cookie: `arsvine_post_access=${token}` },
      }),
      context,
    );
    expect(response.status).toBe(416);
    expect(response.headers.get('Content-Range')).toBe('bytes */21');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
    expect(await response.text()).toBe('');

    fakeRuntime.content.streamAsset.mockRejectedValueOnce(
      new Error('Runtime gateway GET /v1/content/posts/private-post/assets/1 failed: 416'),
    );
    const rejected416 = await GET(
      new Request(path, {
        headers: { Range: 'bytes=22-', Cookie: `arsvine_post_access=${token}` },
      }),
      context,
    );
    expect(rejected416.status).toBe(416);
    expect(rejected416.headers.get('Cache-Control')).toBe('private, no-store');
    expect(rejected416.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox");
    expect(await rejected416.text()).toBe('');
  });

  it('returns a zero-copy Uint8Array view over a sliced asset buffer', async () => {
    const token = await createAccessGrant('readers');
    const slab = Buffer.from([99, 10, 20, 30, 40, 88]);
    const slice = slab.subarray(1, 5);
    fakeRuntime.content.streamAsset.mockResolvedValueOnce({
      status: 200,
      contentType: 'application/octet-stream',
      body: slice,
    });

    const OriginalResponse = globalThis.Response;
    let capturedBody: BodyInit | null | undefined;
    class CapturingResponse extends OriginalResponse {
      constructor(body?: BodyInit | null, init?: ResponseInit) {
        super(body, init);
        capturedBody = body;
      }
    }
    vi.stubGlobal('Response', CapturingResponse);

    const response = await GET(
      new Request(path, { headers: { Cookie: `arsvine_post_access=${token}` } }),
      context,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Length')).toBe('4');
    expect(capturedBody).toBeInstanceOf(Uint8Array);
    const view = capturedBody as Uint8Array;
    expect(view.buffer === slice.buffer).toBe(true);
    expect(view.byteOffset).toBe(slice.byteOffset);
    expect(view.byteLength).toBe(slice.byteLength);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([10, 20, 30, 40]));
  });
});
