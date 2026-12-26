import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { casUrl, type LogicalManifestEntry } from '@arsvine/sdk/media';
import { NotProvisionedError } from '@arsvine/sdk/runtime';
import {
  checkCatalogReady,
  getCollectionAssets,
  getHomeAssets,
  getLinkAssets,
  getStaticCatalogAssets,
  getWorksAssets,
} from '@/features/assets/server/catalog/catalog-provider';
import { setRuntimeClientForTest } from '@/shared/server/runtime';
import { createFakeRuntimeClient, type FakeRuntimeSpies } from '../../shared/fakeRuntimeClient';

function digest(seed: string): string {
  return createHash('sha256').update(seed).digest('hex');
}

function publicImageEntry(logicalPath: string, ext = 'webp'): LogicalManifestEntry {
  return {
    logicalPath,
    sha256: digest(logicalPath),
    size: 1024,
    mime: ext === 'png' ? 'image/png' : 'image/webp',
    ext,
    visibility: 'public',
  };
}

function privateSectionEntry(logicalPath: string, body: Buffer): LogicalManifestEntry {
  return {
    logicalPath,
    sha256: createHash('sha256').update(body).digest('hex'),
    size: body.length,
    mime: 'application/json',
    ext: 'json',
    visibility: 'private',
  };
}

interface FixtureRelease {
  revision: string;
  sections: Record<string, unknown>;
  publicEntries: LogicalManifestEntry[];
}

function createFixtureRuntime(initialRelease: FixtureRelease): {
  spies: FakeRuntimeSpies;
  setRelease: (next: FixtureRelease) => void;
} {
  let current = initialRelease;

  const buildEntries = (): LogicalManifestEntry[] => {
    const privateEntries = Object.entries(current.sections).map(([section, payload]) =>
      privateSectionEntry(`catalog/${section}.json`, Buffer.from(JSON.stringify(payload), 'utf8')),
    );
    return [...current.publicEntries, ...privateEntries];
  };

  const spies = createFakeRuntimeClient({
    catalog: {
      pointer: async () => ({
        revision: current.revision,
        count: buildEntries().length,
      }),
      entries: async (prefix) => {
        const all = buildEntries();
        return prefix ? all.filter((entry) => entry.logicalPath.startsWith(prefix)) : all;
      },
      readPrivate: async (logicalPath) => {
        const prefix = 'catalog/';
        const suffix = '.json';
        if (!logicalPath.startsWith(prefix) || !logicalPath.endsWith(suffix)) {
          throw new Error(`Runtime gateway GET /v1/cas/private/${logicalPath} failed: 404`);
        }
        const section = logicalPath.slice(prefix.length, -suffix.length);
        if (!(section in current.sections)) {
          throw new Error(`Runtime gateway GET /v1/cas/private/${logicalPath} failed: 404`);
        }
        return {
          status: 200,
          contentType: 'application/json',
          body: Buffer.from(JSON.stringify(current.sections[section]), 'utf8'),
        };
      },
    },
  });

  return {
    spies,
    setRelease(next) {
      current = next;
    },
  };
}

function buildDefaultRelease(): FixtureRelease {
  const homeKeys = [
    'realm/images/home/home-published.a1b2c3d4.webp',
    'realm/images/home/home-default.a1b2c3d4.webp',
    'realm/images/home/home-draft.a1b2c3d4.webp',
  ];
  const workItems = [
    {
      id: 'work-alpha-old',
      status: 'published',
      objectKey: 'realm/images/works/work-alpha-old.a1b2c3d4.webp',
      collection: 'alpha',
      tags: ['web'],
      order: 1,
      date: '2026-07-01',
    },
    {
      id: 'work-alpha-new',
      status: 'published',
      objectKey: 'realm/images/works/work-alpha-new.a1b2c3d4.webp',
      collection: 'alpha',
      tags: ['web'],
      order: 1,
      date: '2026-07-02',
    },
    {
      id: 'work-alpha-api',
      status: 'published',
      objectKey: 'realm/images/works/work-alpha-api.a1b2c3d4.webp',
      collection: 'alpha',
      tags: ['api'],
      order: 2,
      date: '2026-07-03',
    },
    {
      id: 'work-beta-web',
      status: 'published',
      objectKey: 'realm/images/works/work-beta-web.a1b2c3d4.webp',
      collection: 'beta',
      tags: ['web'],
      order: 3,
      date: '2026-07-04',
    },
    ...Array.from({ length: 9 }, (_, index) => {
      const n = String(index + 5).padStart(2, '0');
      return {
        id: `work-${n}`,
        status: 'published',
        objectKey: `realm/images/works/work-${n}.a1b2c3d4.webp`,
        order: index + 5,
        date: `2026-07-${n}`,
      };
    }),
    {
      id: 'work-draft',
      status: 'draft',
      objectKey: 'realm/images/works/work-draft.a1b2c3d4.webp',
      order: 0,
      date: '2026-07-14',
    },
  ];
  const collectionKeys = [
    'realm/images/collections/collection-old.a1b2c3d4.webp',
    'realm/images/collections/collection-new.a1b2c3d4.webp',
    'realm/images/collections/collection-draft.a1b2c3d4.webp',
  ];
  const linkKey = 'realm/images/links/avatar.a1b2c3d4.webp';
  const staticKey = 'realm/images/qr.first.webp';

  const allPublicKeys = [
    ...homeKeys,
    ...workItems.map((item) => item.objectKey),
    ...collectionKeys,
    linkKey,
    staticKey,
  ];

  return {
    revision: '20260708T000000Z',
    publicEntries: allPublicKeys.map((key) => publicImageEntry(key)),
    sections: {
      home: {
        items: [
          {
            id: 'home-published',
            status: 'published',
            title: 'Published Home',
            objectKey: homeKeys[0],
            order: 1,
            date: '2026-07-01',
          },
          {
            id: 'home-default',
            objectKey: homeKeys[1],
            order: 1,
            date: '2026-07-02',
          },
          {
            id: 'home-draft',
            status: 'draft',
            objectKey: homeKeys[2],
            order: 0,
            date: '2026-07-03',
          },
        ],
      },
      works: workItems,
      collections: {
        collections: [
          {
            slug: 'alpha',
            items: [
              {
                id: 'collection-old',
                status: 'published',
                objectKey: collectionKeys[0],
                order: 1,
                date: '2026-07-01',
              },
              {
                id: 'collection-new',
                status: 'published',
                objectKey: collectionKeys[1],
                order: 1,
                date: '2026-07-02',
              },
              {
                id: 'collection-draft',
                status: 'draft',
                objectKey: collectionKeys[2],
                order: 0,
                date: '2026-07-03',
              },
            ],
          },
        ],
      },
      links: [
        {
          id: 'link-one',
          status: 'published',
          title: 'Friend',
          objectKey: linkKey,
          order: 1,
          date: '2026-07-01',
        },
      ],
      'static-assets': {
        assets: {
          'site/about-qr': { objectKey: staticKey, alt: 'QR' },
        },
      },
    },
  };
}

describe('catalog provider (runtime CAS)', () => {
  let runtime: ReturnType<typeof createFixtureRuntime>;

  beforeEach(() => {
    runtime = createFixtureRuntime(buildDefaultRelease());
    setRuntimeClientForTest(runtime.spies.client);
  });

  afterEach(() => {
    setRuntimeClientForTest(null);
  });

  it('degrades static catalog assets to an empty map when catalog is not provisioned', async () => {
    const unprovisioned = createFakeRuntimeClient();
    setRuntimeClientForTest(unprovisioned.client);

    await expect(getStaticCatalogAssets()).resolves.toEqual({});
    await expect(getHomeAssets()).rejects.toBeInstanceOf(NotProvisionedError);
    await expect(checkCatalogReady()).rejects.toBeInstanceOf(NotProvisionedError);
  });

  it('propagates non-NotProvisioned gateway errors without falling back to empty data', async () => {
    runtime.spies.catalog.pointer.mockRejectedValueOnce(
      new Error('Runtime gateway GET /v1/manifest/pointer failed: 503'),
    );
    await expect(getHomeAssets()).rejects.toThrow(/503/);
  });

  it('shares immutable sections per revision and observes the next atomic pointer switch', async () => {
    const [first, simultaneous] = await Promise.all([
      getStaticCatalogAssets(),
      getStaticCatalogAssets(),
    ]);
    expect(simultaneous).toBe(first);
    expect(await getStaticCatalogAssets()).toBe(first);
    expect(first['site/about-qr']).toEqual({
      objectKey: 'realm/images/qr.first.webp',
      url: casUrl(digest('realm/images/qr.first.webp'), 'webp'),
      alt: 'QR',
      width: undefined,
      height: undefined,
    });
    expect(runtime.spies.catalog.readPrivate).toHaveBeenCalledTimes(1);
    expect(runtime.spies.catalog.readPrivate).toHaveBeenCalledWith('catalog/static-assets.json');

    const secondKey = 'realm/images/qr.second.webp';
    const nextRelease = buildDefaultRelease();
    nextRelease.revision = '20260708T000001Z';
    nextRelease.publicEntries.push(publicImageEntry(secondKey));
    nextRelease.sections['static-assets'] = {
      assets: { 'site/about-qr': { objectKey: secondKey } },
    };
    runtime.setRelease(nextRelease);

    const updated = await getStaticCatalogAssets();
    expect(updated['site/about-qr']).toMatchObject({
      objectKey: secondKey,
      url: casUrl(digest(secondKey), 'webp'),
    });
  });

  it('projects only published home images with immutable CAS URLs from an items envelope', async () => {
    const items = await getHomeAssets();

    expect(items.map((item) => item.id)).toEqual(['home-default', 'home-published']);
    expect(items[0]).toMatchObject({
      id: 'home-default',
      title: '',
      description: '',
      alt: '',
      objectKey: 'realm/images/home/home-default.a1b2c3d4.webp',
      url: casUrl(digest('realm/images/home/home-default.a1b2c3d4.webp'), 'webp'),
      tags: [],
    });
  });

  it('filters, sorts, and paginates works with CAS URLs after projecting published images', async () => {
    const firstPage = await getWorksAssets();
    const secondPage = await getWorksAssets({ page: 2 });
    const filtered = await getWorksAssets({ collection: 'alpha', tag: 'web' });

    expect(firstPage).toMatchObject({ page: 1, pageSize: 12, total: 13, totalPages: 2 });
    expect(firstPage.items.map((item) => item.id)).toEqual([
      'work-alpha-new',
      'work-alpha-old',
      'work-alpha-api',
      'work-beta-web',
      'work-05',
      'work-06',
      'work-07',
      'work-08',
      'work-09',
      'work-10',
      'work-11',
      'work-12',
    ]);
    expect(firstPage.items[0].url).toBe(
      casUrl(digest('realm/images/works/work-alpha-new.a1b2c3d4.webp'), 'webp'),
    );
    expect(secondPage).toMatchObject({ page: 2, pageSize: 12, total: 13, totalPages: 2 });
    expect(secondPage.items.map((item) => item.id)).toEqual(['work-13']);
    expect(filtered).toMatchObject({ page: 1, pageSize: 12, total: 2, totalPages: 1 });
    expect(filtered.items.map((item) => item.id)).toEqual(['work-alpha-new', 'work-alpha-old']);
  });

  it('reads nested collection and link sections and verifies full readiness', async () => {
    const result = await getCollectionAssets('alpha');
    expect(result).toMatchObject({ page: 1, pageSize: 12, total: 2, totalPages: 1 });
    expect(result.items.map((item) => item.id)).toEqual(['collection-new', 'collection-old']);
    expect(result.items[0].url).toBe(
      casUrl(digest('realm/images/collections/collection-new.a1b2c3d4.webp'), 'webp'),
    );

    const links = await getLinkAssets();
    expect(links).toHaveLength(1);
    expect(links[0].url).toBe(casUrl(digest('realm/images/links/avatar.a1b2c3d4.webp'), 'webp'));

    await expect(checkCatalogReady()).resolves.toBeUndefined();
  });

  it('rejects private or missing manifest entries rather than leaking non-public CAS assets', async () => {
    const broken = buildDefaultRelease();
    broken.revision = '20260708T000002Z';
    broken.sections.links = [
      {
        id: 'leak-attempt',
        status: 'published',
        objectKey: 'catalog/home.json',
      },
    ];
    runtime.setRelease(broken);

    await expect(getLinkAssets()).rejects.toThrow(/not public/i);

    const missing = buildDefaultRelease();
    missing.revision = '20260708T000003Z';
    missing.sections.links = [
      {
        id: 'dangling',
        status: 'published',
        objectKey: 'realm/images/links/missing.webp',
      },
    ];
    runtime.setRelease(missing);

    await expect(getLinkAssets()).rejects.toThrow(/missing from manifest/i);
  });

  it('rejects duplicate logicalPath entries in the runtime manifest', async () => {
    const duplicate = buildDefaultRelease();
    duplicate.revision = '20260708T000004Z';
    duplicate.publicEntries.push({
      ...duplicate.publicEntries[0],
      sha256: digest('duplicate-override'),
    });
    runtime.setRelease(duplicate);

    await expect(getHomeAssets()).rejects.toThrow(/duplicate.*logicalPath/i);
    await expect(checkCatalogReady()).rejects.toThrow(/duplicate.*logicalPath/i);
  });

  it('fails checkCatalogReady when any section references a missing or private objectKey', async () => {
    const dangling = buildDefaultRelease();
    dangling.revision = '20260708T000005Z';
    dangling.sections['static-assets'] = {
      assets: {
        fontsCriticalCss: { objectKey: 'shared/fonts/realm-fonts-critical.missing00000.css' },
      },
    };
    runtime.setRelease(dangling);

    await expect(checkCatalogReady()).rejects.toThrow(/missing from manifest/i);

    const privateRef = buildDefaultRelease();
    privateRef.revision = '20260708T000006Z';
    privateRef.sections.works = [
      {
        id: 'work-private-ref',
        status: 'published',
        objectKey: 'catalog/home.json',
      },
    ];
    runtime.setRelease(privateRef);

    await expect(checkCatalogReady()).rejects.toThrow(/not public/i);
  });

  it('resolves CAS font stylesheets and first-paint font from static-assets', async () => {
    const fontRelease = buildDefaultRelease();
    fontRelease.revision = '20260708T000007Z';
    const criticalKey = 'shared/fonts/realm-fonts-critical.abcdef123456.css';
    const extendedKey = 'shared/fonts/realm-fonts-extended.fedcba654321.css';
    const firstPaintKey = 'shared/fonts/dosis/dosis.woff2';
    fontRelease.publicEntries.push(
      {
        logicalPath: criticalKey,
        sha256: digest(criticalKey),
        size: 512,
        mime: 'text/css',
        ext: 'css',
        visibility: 'public',
      },
      {
        logicalPath: extendedKey,
        sha256: digest(extendedKey),
        size: 2048,
        mime: 'text/css',
        ext: 'css',
        visibility: 'public',
      },
      {
        logicalPath: firstPaintKey,
        sha256: digest(firstPaintKey),
        size: 16384,
        mime: 'font/woff2',
        ext: 'woff2',
        visibility: 'public',
      },
    );
    fontRelease.sections['static-assets'] = {
      assets: {
        fontsCriticalCss: { objectKey: criticalKey },
        fontsExtendedCss: { objectKey: extendedKey },
        fontsFirstPaint: { objectKey: firstPaintKey },
      },
    };
    runtime.setRelease(fontRelease);

    await expect(checkCatalogReady()).resolves.toBeUndefined();
    const staticAssets = await getStaticCatalogAssets();
    expect(staticAssets.fontsCriticalCss.url).toBe(casUrl(digest(criticalKey), 'css'));
    expect(staticAssets.fontsExtendedCss.url).toBe(casUrl(digest(extendedKey), 'css'));
    expect(staticAssets.fontsFirstPaint.url).toBe(casUrl(digest(firstPaintKey), 'woff2'));
  });
});
