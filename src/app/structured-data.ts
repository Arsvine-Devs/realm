import { htmlLangMap, type Locale } from '@/shared/contracts/locale';
import { getSiteUrl, siteConfig } from '@/shared/config/site';
import type { BlogPostMeta } from '@/shared/types';

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

export function websiteJsonLd(locale: Locale): Record<string, unknown> {
  const siteUrl = getSiteUrl().replace(/\/$/, '');
  const homeUrl = `${siteUrl}/${locale}`;

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${siteUrl}/#website`,
        url: homeUrl,
        name: siteConfig.name,
        description: siteConfig.metaDescription,
        inLanguage: htmlLangMap[locale],
        publisher: { '@id': `${siteUrl}/#person` },
      },
      {
        '@type': 'Person',
        '@id': `${siteUrl}/#person`,
        name: siteConfig.author,
        url: homeUrl,
        sameAs: Object.values(siteConfig.social).filter(Boolean),
      },
    ],
  };
}

export function blogPostingJsonLd(
  locale: Locale,
  slug: string,
  meta: BlogPostMeta,
): Record<string, unknown> {
  const siteUrl = getSiteUrl().replace(/\/$/, '');
  const url = `${siteUrl}/${locale}/blog/${slug}`;
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    '@id': `${url}#article`,
    headline: meta.title,
    description: meta.excerpt,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    datePublished: meta.date,
    dateModified: meta.updated ?? meta.date,
    inLanguage: htmlLangMap[locale],
    image: [`${siteUrl}${siteConfig.assets.ogImage}`],
    author: { '@type': 'Person', name: siteConfig.author, url: siteUrl },
    publisher: { '@type': 'Person', name: siteConfig.author, url: siteUrl },
  };
  if (meta.tags.length > 0) {
    data.keywords = meta.tags.join(', ');
  }
  return data;
}
