import { SITE_FONT_ASSET_KEYS } from '@/shared/config/site';
import { isCatalogAssetReference } from '@/shared/lib/media';
import type { PublicCatalogStaticAsset } from './catalog-provider';

const SITE_FONT_ASSET_KEY_SET = new Set<string>(Object.values(SITE_FONT_ASSET_KEYS));

function hasStaticImageAssets(assets: Record<string, PublicCatalogStaticAsset>): boolean {
  return Object.keys(assets).some((key) => !SITE_FONT_ASSET_KEY_SET.has(key));
}

function hydrateNode<T>(
  value: T,
  assets: Record<string, PublicCatalogStaticAsset>,
  hasImageAssets: boolean,
): T {
  if (Array.isArray(value)) {
    return value.map((item) => hydrateNode(item, assets, hasImageAssets)) as T;
  }
  if (!value || typeof value !== 'object') return value;
  if (isCatalogAssetReference(value as never)) {
    const catalogReference = value as unknown as { catalogKey: string; alt?: string };
    const catalogAsset = assets[catalogReference.catalogKey];
    if (!catalogAsset) {
      if (!hasImageAssets) return value;
      throw new Error(`Catalog does not contain ${catalogReference.catalogKey}`);
    }
    const metadata = Object.fromEntries(
      Object.entries({
        alt: catalogReference.alt || catalogAsset.alt,
        width: catalogAsset.width,
        height: catalogAsset.height,
      }).filter(([, entry]) => entry !== undefined),
    );
    return { ...metadata, url: catalogAsset.url } as T;
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      hydrateNode(item, assets, hasImageAssets),
    ]),
  ) as T;
}

export function hydrateCatalogAssets<T>(
  value: T,
  assets: Record<string, PublicCatalogStaticAsset>,
): T {
  return hydrateNode(value, assets, hasStaticImageAssets(assets));
}
