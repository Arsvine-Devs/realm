import { isSafeBlogSlugSegment } from '@/features/blog/model/blogClient';
import { hasValidAccessGrant } from '@/shared/lib/content/access-grant';
import {
  ContentServiceError,
  fetchProtectedAsset,
  fetchPublishedPostEntry,
} from '@/shared/lib/content/content-api';
import { parseCookieHeader } from '@/shared/server/http';

const assetId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string; id: string }> },
) {
  const { slug, id } = await context.params;
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    Vary: 'Cookie',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  if (!isSafeBlogSlugSegment(slug) || !assetId.test(id)) {
    return new Response(null, { status: 404, headers });
  }

  try {
    const post = await fetchPublishedPostEntry(slug);
    const group = post?.access.mode === 'totp' ? post.access.group?.trim() : undefined;
    if (!group) return new Response(null, { status: 404, headers });
    const cookies = parseCookieHeader(request.headers.get('cookie'));
    if (!(await hasValidAccessGrant({ cookies }, group))) {
      return new Response(null, { status: 403, headers });
    }

    const asset = await fetchProtectedAsset(slug, id, {
      accessGroup: group,
      range: request.headers.get('range'),
      signal: request.signal,
    });
    if (asset.status !== 200 && asset.status !== 206) {
      if (asset.status === 416 && asset.contentRange) {
        headers.set('Content-Range', asset.contentRange);
      }
      const status = [403, 404, 416].includes(asset.status) ? asset.status : 502;
      return new Response(null, { status, headers });
    }

    headers.set('Content-Type', asset.contentType || 'application/octet-stream');
    headers.set('Content-Length', String(asset.body.byteLength));
    headers.set('Accept-Ranges', 'bytes');
    if (asset.contentRange) {
      headers.set('Content-Range', asset.contentRange);
    }
    const body =
      asset.body.buffer instanceof ArrayBuffer
        ? new Uint8Array(asset.body.buffer, asset.body.byteOffset, asset.body.byteLength)
        : new Uint8Array(asset.body);
    return new Response(body, { status: asset.status, headers });
  } catch (error) {
    if (
      error instanceof ContentServiceError &&
      error.status &&
      [403, 404, 416].includes(error.status)
    ) {
      if (error.status === 416 && error.contentRange) {
        headers.set('Content-Range', error.contentRange);
      }
      return new Response(null, { status: error.status, headers });
    }
    return new Response(null, { status: 502, headers });
  }
}
