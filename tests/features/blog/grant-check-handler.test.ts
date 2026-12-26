import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import handler from '@/features/blog/server/grantCheckHandler';
import { createAccessGrant } from '@/shared/lib/content/access-grant';
import { setRuntimeClientForTest } from '@/shared/server/runtime';
import {
  createFakeRuntimeClient,
  type FakeRuntimeSpies,
} from '@/../tests/shared/fakeRuntimeClient';

const TEST_SECRET = 'grant-check-test-secret';
let fakeRuntime: FakeRuntimeSpies;

beforeEach(() => {
  fakeRuntime = createFakeRuntimeClient({
    secrets: { get: async () => TEST_SECRET },
  });
  setRuntimeClientForTest(fakeRuntime.client);
});

afterEach(() => {
  setRuntimeClientForTest(null);
});

describe('/api/grant-check', () => {
  it('returns 400 when group query parameter is missing', async () => {
    const response = await handler(new Request('https://arsvine.com/api/grant-check'));
    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('returns granted: true for a valid signed access cookie', async () => {
    const token = await createAccessGrant('friends');
    const response = await handler(
      new Request('https://arsvine.com/api/grant-check?group=friends', {
        headers: { Cookie: `arsvine_post_access=${token}` },
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, granted: true });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Vary')).toBe('Cookie');
  });

  it('fails closed with granted: false when ACCESS_GRANT_SECRET fails', async () => {
    const token = await createAccessGrant('friends');
    const failing = createFakeRuntimeClient({
      secrets: {
        get: async () => {
          throw new Error('Runtime gateway GET /v1/secrets/ACCESS_GRANT_SECRET failed: 503');
        },
      },
    });
    setRuntimeClientForTest(failing.client);

    const response = await handler(
      new Request('https://arsvine.com/api/grant-check?group=friends', {
        headers: { Cookie: `arsvine_post_access=${token}` },
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, granted: false });
  });
});
