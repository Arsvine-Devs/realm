import { expect, it } from 'vitest';
import { casUrl } from '@arsvine/sdk/media';
import { hydrateCatalogAssets } from '@/features/assets/server/catalog/hydrate-catalog-assets';
import { SITE_FONT_ASSET_KEYS } from '@/shared/config/site';

const SAMPLE_SHA = 'a'.repeat(64);
const FONT_CSS_SHA = 'b'.repeat(64);
const FONT_EXT_SHA = 'c'.repeat(64);
const FONT_WOFF_SHA = 'd'.repeat(64);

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

it('leaves catalog references untouched when static-assets only contains auto-generated font keys', () => {
  const fontOnlyCatalog = {
    [SITE_FONT_ASSET_KEYS.criticalStylesheet]: {
      objectKey: 'shared/fonts/realm-fonts-critical.111111111111.css',
      url: casUrl(FONT_CSS_SHA, 'css'),
    },
    [SITE_FONT_ASSET_KEYS.extendedStylesheet]: {
      objectKey: 'shared/fonts/realm-fonts-extended.222222222222.css',
      url: casUrl(FONT_EXT_SHA, 'css'),
    },
    [SITE_FONT_ASSET_KEYS.firstPaintFont]: {
      objectKey: 'shared/fonts/dosis/dosis.woff2',
      url: casUrl(FONT_WOFF_SHA, 'woff2'),
    },
  };
  const payload = {
    cover: { catalogKey: 'covers/demo', alt: 'Demo cover' },
    gallery: [{ catalogKey: 'friends/avatar' }],
  };

  expect(hydrateCatalogAssets(payload, fontOnlyCatalog)).toEqual(payload);
});

it('still throws when static-assets contains image assets alongside font keys and a reference is missing', () => {
  const mixedCatalog = {
    [SITE_FONT_ASSET_KEYS.criticalStylesheet]: {
      objectKey: 'shared/fonts/realm-fonts-critical.111111111111.css',
      url: casUrl(FONT_CSS_SHA, 'css'),
    },
    'decor/noise': {
      objectKey: 'realm/decor/noise.12345678.webp',
      url: casUrl(SAMPLE_SHA, 'webp'),
    },
  };

  expect(() => hydrateCatalogAssets({ catalogKey: 'covers/missing' }, mixedCatalog)).toThrow(
    'Catalog does not contain covers/missing',
  );
});
