import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import LifeDetailPage from '@/features/life/ui/LifeDetailPage';
import { getStaticCatalogAssets } from '@/features/assets/server/catalog/catalog-provider';
import { hydrateCatalogAssets } from '@/features/assets/server/catalog/hydrate-catalog-assets';
import { loadLife, resolveLifeItem } from '@/app/i18n/data';
import { type Locale } from '@/app/i18n/config';
import { localizedMetadata } from '@/app/metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const resolved = resolveLifeItem(slug, locale);
  return resolved
    ? localizedMetadata(
        locale,
        `/life/${slug}`,
        { title: `${resolved.item.title.toUpperCase()} // LIFE`, description: resolved.item.title },
        { type: 'article' },
      )
    : {};
}

export default async function LifeDetail({
  params,
}: {
  params: Promise<{ locale: Locale; slug: string }>;
}) {
  const { locale, slug } = await params;
  const resolved = resolveLifeItem(slug, locale);
  if (!resolved) notFound();
  const catalogAssets = await getStaticCatalogAssets();
  const life = loadLife(locale);
  const items = [...life.gameData, ...life.travelData, ...life.otherData];
  const index = items.findIndex(({ id }) => id === resolved.item.id);
  const previous = index > 0 ? items[index - 1] : null;
  const next = items[index + 1] ?? null;
  return (
    <LifeDetailPage
      locale={locale}
      item={hydrateCatalogAssets(resolved.item, catalogAssets)}
      previousItem={previous && { id: previous.id, title: previous.title }}
      nextItem={next && { id: next.id, title: next.title }}
      translationStatus={resolved.status}
      actualLocale={resolved.actualLocale}
      originLocale={resolved.originLocale}
    />
  );
}
