import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { blogPostingJsonLd, serializeJsonLd, websiteJsonLd } from '@/app/structured-data';
import type { BlogPostMeta } from '@/shared/types';

function readRoot(relativePath: string): string {
  return readFileSync(path.join(process.cwd(), relativePath), 'utf8');
}

const postMeta: BlogPostMeta = {
  slug: 'post',
  title: 'Post </script> title',
  date: '2026-12-01',
  updated: '2026-12-02',
  excerpt: 'Summary',
  tags: ['one', 'two'],
  readingMinutes: 2,
  access: { mode: 'public' },
};

describe('realm SEO contract', () => {
  it('keeps crawl directives out of API, beacon, and access prefixes', () => {
    const robots = readRoot('src/app/robots.txt/route.ts');
    expect(robots).toContain('Disallow: /api/');
    expect(robots).toContain('Disallow: /_a/');
    expect(robots).toContain('Disallow: /access/');
    expect(robots).toContain('Sitemap: ${baseUrl}/sitemap.xml');
  });

  it('sitemap only lists canonical content routes and allows short shared caching', () => {
    const sitemap = readRoot('src/app/sitemap.xml/route.ts');
    expect(sitemap).toContain(
      "const staticPaths = ['/', '/content', '/friends', '/tweets', '/copyright'];",
    );
    for (const redirectRoute of ['life', 'blog', 'about', 'experience', 'works', 'contact']) {
      expect(sitemap).not.toContain(`'/${redirectRoute}'`);
    }
    expect(sitemap).toContain('Cache-Control');
    expect(sitemap).toContain('public, max-age=600, stale-while-revalidate=3600');
    expect(sitemap).not.toContain("'Cache-Control': 'no-store'");
  });

  it('injects noindex headers for API, beacon, and access routes', () => {
    const config = readRoot('next.config.js');
    expect(config).toContain("key: 'X-Robots-Tag', value: 'noindex, nofollow'");
    for (const source of [
      "'/api/:path*'",
      "'/_a/:path*'",
      "'/access/:path*'",
      "'/:locale/access/:path*'",
    ]) {
      expect(config).toContain(`source: ${source}`);
    }
  });

  it('emits WebSite and Person structured data with escaped serialization', () => {
    const graph = websiteJsonLd('en')['@graph'];
    expect(Array.isArray(graph)).toBe(true);
    const nodes = graph as Record<string, unknown>[];
    expect(nodes.map((node) => node['@type'])).toEqual(['WebSite', 'Person']);
    expect(nodes[0]?.inLanguage).toBe('en-US');
    expect(nodes[0]?.url).toBe('https://arsvine.com/en');

    const serialized = serializeJsonLd({ headline: '</script><script>alert(1)</script>' });
    expect(serialized).not.toContain('<');
    expect(serialized).toContain('\\u003c/script\\u003e');
  });

  it('emits BlogPosting structured data only for public posts', () => {
    const data = blogPostingJsonLd('zh-CN', 'post', postMeta);
    expect(data['@type']).toBe('BlogPosting');
    expect(data.url).toBe('https://arsvine.com/zh-CN/blog/post');
    expect(data.headline).toBe(postMeta.title);
    expect(data.dateModified).toBe('2026-12-02');
    expect(data.keywords).toBe('one, two');

    const source = readRoot('src/app/[locale]/blog/[slug]/page.tsx');
    expect(source).toContain(
      "robots: entry.access.mode === 'public' ? undefined : { index: false, follow: false }",
    );
    expect(source).toContain('blogPostingJsonLd(locale, slug, post.meta)');
    expect(source.indexOf('blogPostingJsonLd(locale, slug, post.meta)')).toBeGreaterThan(
      source.indexOf("access.mode !== 'public'"),
    );
  });
});
