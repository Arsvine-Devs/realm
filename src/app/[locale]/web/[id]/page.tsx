import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import WebDetailPage from '@/features/portfolio/ui/WebDetailPage';
import { getStaticCatalogAssets } from '@/features/assets/server/catalog/catalog-provider';
import { hydrateCatalogAssets } from '@/features/assets/server/catalog/hydrate-catalog-assets';
import { loadProjects, resolveWebProject } from '@/app/i18n/data';
import { type Locale } from '@/app/i18n/config';
import { localizedMetadata } from '@/app/metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale; id: string }>;
}): Promise<Metadata> {
  const { locale, id } = await params;
  const resolved = resolveWebProject(Number(id), locale);
  return resolved
    ? localizedMetadata(
        locale,
        `/web/${id}`,
        {
          title: `${resolved.project.title.toUpperCase()} // WORKS`,
          description: resolved.project.title,
        },
        { type: 'article' },
      )
    : {};
}

export default async function WebDetail({
  params,
}: {
  params: Promise<{ locale: Locale; id: string }>;
}) {
  const { locale, id } = await params;
  const resolved = resolveWebProject(Number(id), locale);
  if (!resolved) notFound();
  const catalogAssets = await getStaticCatalogAssets();
  const projects = loadProjects(locale);
  const index = projects.webProjects.findIndex(({ id }) => id === resolved.project.id);
  const previous = index > 0 ? projects.webProjects[index - 1] : null;
  const next = projects.webProjects[index + 1] ?? null;
  return (
    <WebDetailPage
      locale={locale}
      project={hydrateCatalogAssets(resolved.project, catalogAssets)}
      previousProject={previous && { id: previous.id, title: previous.title }}
      nextProject={next && { id: next.id, title: next.title }}
      copyableTokens={projects.copyableTokens}
      translationStatus={resolved.status}
      actualLocale={resolved.actualLocale}
      originLocale={resolved.originLocale}
    />
  );
}
