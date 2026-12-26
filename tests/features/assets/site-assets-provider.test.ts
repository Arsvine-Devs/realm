import { expect, it } from 'vitest';
import { casUrl } from '@arsvine/sdk/media';
import { hydrateCatalogAssets } from '@/features/assets/server/catalog/hydrate-catalog-assets';

const SAMPLE_SHA = 'a'.repeat(64);

it('hydrates a catalog asset to its immutable CAS URL', () => {
  const ref = { catalogKey: 'decor/noise' };
  const url = casUrl(SAMPLE_SHA, 'webp');
  const catalog = {
    'decor/noise': {
      objectKey: 'realm/decor/noise.12345678.webp',
      url,
    },
  };
  expect(hydrateCatalogAssets(ref, catalog)).toEqual({ url });
  expect(hydrateCatalogAssets(ref, {})).toEqual(ref);
});
