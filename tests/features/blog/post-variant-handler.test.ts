import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import handler from '@/features/blog/server/postVariantHandler';
import { createAccessGrant } from '@/shared/lib/content/access-grant';
import { setRuntimeClientForTest } from '@/shared/server/runtime';
import {
  createFakeRuntimeClient,
  type FakeRuntimeSpies,
} from '@/../tests/shared/fakeRuntimeClient';

const TEST_SECRET = 'post-variant-test-secret';
let fakeRuntime: FakeRuntimeSpies;

function createRequest(cookie?: string) {
  return new Request('https://arsvine.com/api/post-variant?locale=zh-CN&slug=protected-post', {
    headers: cookie ? { Cookie: cookie } : undefined,
  });
}

function makeProtectedIndex(group = 'family') {
  return {
    posts: [
      {
        slug: 'protected-post',
        date: '2026-06-08',
        updatedAt: '2026-06-08T00:00:00Z',
        tags: [],
        pinned: false,
        access: { mode: 'totp', group },
        availableLocales: ['zh-CN'],
      },
    ],
  };
}

describe('/api/post-variant', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakeRuntime = createFakeRuntimeClient({
      secrets: { get: async () => TEST_SECRET },
      content: {
        listPosts: async () => makeProtectedIndex('family'),
      },
    });
    setRuntimeClientForTest(fakeRuntime.client);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setRuntimeClientForTest(null);
  });

  it('rejects unauthorized protected requests before fetching article content', async () => {
    const response = await handler(createRequest());
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body).toEqual({
      ok: false,
      error: { code: 'FORBIDDEN', message: 'Access grant required.' },
    });
    expect(fakeRuntime.content.getVariant).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Vary')).toBe('Cookie');
  });

  it('allows protected content only after a valid access grant', async () => {
    const token = await createAccessGrant('family');
    fakeRuntime.content.getVariant.mockResolvedValue({
      variant: {
        slug: 'protected-post',
        locale: 'zh-CN',
        title: 'Protected Post',
        excerpt: 'Secret',
        tags: [],
        date: '2026-06-08',
        access: { mode: 'totp', group: 'family' },
        bodyMarkdown: '# secret',
        assets: {},
      },
    });

    const response = await handler(createRequest(`arsvine_post_access=${token}`));

    expect(response.status).toBe(200);
    expect(fakeRuntime.content.getVariant).toHaveBeenCalledWith('protected-post', 'zh-CN', {
      accessGroup: 'family',
    });
    expect(await response.json()).toMatchObject({
      ok: true,
      bodyDocument: { markdown: '# secret', assets: {} },
    });
  });

  it('checks the access group returned with the body if publication changed during the request', async () => {
    fakeRuntime.content.listPosts.mockResolvedValue(makeProtectedIndex('old-group'));
    const token = await createAccessGrant('old-group');
    fakeRuntime.content.getVariant.mockResolvedValue({
      variant: {
        slug: 'protected-post',
        locale: 'zh-CN',
        access: { mode: 'totp', group: 'new-group' },
        bodyMarkdown: '# secret',
        assets: {},
      },
    });

    const response = await handler(createRequest(`arsvine_post_access=${token}`));

    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain('# secret');
  });

  it('fails closed with 403 when ACCESS_GRANT_SECRET cannot be resolved', async () => {
    const token = await createAccessGrant('family');
    const failing = createFakeRuntimeClient({
      secrets: {
        get: async () => {
          throw new Error('Runtime gateway GET /v1/secrets/ACCESS_GRANT_SECRET failed: 503');
        },
      },
      content: {
        listPosts: async () => makeProtectedIndex('family'),
      },
    });
    setRuntimeClientForTest(failing.client);

    const response = await handler(createRequest(`arsvine_post_access=${token}`));

    expect(response.status).toBe(403);
    expect(failing.content.getVariant).not.toHaveBeenCalled();
  });
});
