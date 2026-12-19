import { mkdtemp, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getCollectionAssets,
  getHomeAssets,
  getStaticCatalogAssets,
  getWorksAssets,
} from '@/features/assets/server/catalog/catalog-provider';

describe('catalog provider', () => {
  beforeEach(() => {
    const root = resolve('tests/fixtures/private-root');
    vi.stubEnv('REALM_CATALOG_ROOT', root);
    vi.stubEnv('REALM_CATALOG_POINTER', resolve(root, 'realm/catalog/current.json'));
  });

  afterEach(() => vi.unstubAllEnvs());

  it('reports a missing current pointer without falling back to a different release', async () => {
    vi.stubEnv('REALM_CATALOG_POINTER', resolve('tests/fixtures/missing-pointer.json'));
    await expect(getHomeAssets()).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('shares immutable Catalog sections and observes the next atomic pointer switch', async () => {
    const root = await mkdtemp(resolve(tmpdir(), 'realm-catalog-'));
    const directory = resolve(root, 'realm/catalog');
    const pointer = resolve(directory, 'current.json');
    vi.stubEnv('REALM_CATALOG_ROOT', root);
    vi.stubEnv('REALM_CATALOG_POINTER', pointer);

    async function publish(version: string, objectKey: string) {
      const versionDirectory = resolve(directory, 'versions', version);
      await mkdir(versionDirectory, { recursive: true });
      await writeFile(
        resolve(versionDirectory, 'static-assets.json'),
        JSON.stringify({ assets: { 'site/about-qr': { objectKey } } }),
      );
      const pendingPointer = resolve(directory, 'current.next.json');
      await writeFile(pendingPointer, JSON.stringify({ version }));
      await rename(pendingPointer, pointer);
    }

    try {
      await publish('20260708T000000Z', 'realm/images/qr.first.webp');
      const [first, simultaneous] = await Promise.all([
        getStaticCatalogAssets(),
        getStaticCatalogAssets(),
      ]);
      expect(simultaneous).toBe(first);
      expect(await getStaticCatalogAssets()).toBe(first);

      await publish('20260708T000001Z', 'realm/images/qr.second.webp');
      expect((await getStaticCatalogAssets())['site/about-qr'].objectKey).toBe(
        'realm/images/qr.second.webp',
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('projects only published home images with object keys from an items envelope', async () => {
    const items = await getHomeAssets();

    expect(items.map((item) => item.id)).toEqual(['home-default', 'home-published']);
    expect(items[0]).toMatchObject({
      id: 'home-default',
      title: '',
      description: '',
      alt: '',
      objectKey: 'realm/images/home/home-default.a1b2c3d4.webp',
      tags: [],
    });
  });

  it('filters, sorts, and paginates works after projecting published images', async () => {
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
    expect(secondPage).toMatchObject({ page: 2, pageSize: 12, total: 13, totalPages: 2 });
    expect(secondPage.items.map((item) => item.id)).toEqual(['work-13']);
    expect(filtered).toMatchObject({ page: 1, pageSize: 12, total: 2, totalPages: 1 });
    expect(filtered.items.map((item) => item.id)).toEqual(['work-alpha-new', 'work-alpha-old']);
  });

  it('reads a nested collection envelope before projecting published images', async () => {
    const result = await getCollectionAssets('alpha');

    expect(result).toMatchObject({ page: 1, pageSize: 12, total: 2, totalPages: 1 });
    expect(result.items.map((item) => item.id)).toEqual(['collection-new', 'collection-old']);
  });
});
