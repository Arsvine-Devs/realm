import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { casUrl } from '@arsvine/sdk/media';
import { resolveSiteFontUrls, SITE_FONT_ASSET_KEYS, siteConfig } from '@/shared/config/site';

const { getStaticCatalogAssetsMock } = vi.hoisted(() => ({
  getStaticCatalogAssetsMock: vi.fn(),
}));

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers({ 'x-arsvine-locale': 'zh-CN' })),
}));

vi.mock('@/app/styles/globals.scss', () => ({}));
vi.mock('@/features/navigation/styles/NotFoundPage.module.scss', () => ({}));

vi.mock('@/app/providers/DocumentBootstrapScript', () => ({
  default: () => null,
}));

vi.mock('@/app/providers/DeferredFontStyles', () => ({
  default: ({ href }: { href: string }) => <meta name="deferred-font-stylesheet" content={href} />,
}));

vi.mock('@/app/providers/LocaleClientProviders', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/features/assets/server/catalog/catalog-provider', () => ({
  getStaticCatalogAssets: getStaticCatalogAssetsMock,
}));

import RootLayout from '@/app/layout';

describe('RootLayout global CAS font resolution', () => {
  afterEach(() => {
    getStaticCatalogAssetsMock.mockReset();
  });

  it('uses global CAS font stylesheet and first-paint font URLs when static-assets catalog is provisioned', async () => {
    const criticalUrl = casUrl('1'.repeat(64), 'css');
    const extendedUrl = casUrl('2'.repeat(64), 'css');
    const firstPaintUrl = casUrl('3'.repeat(64), 'woff2');

    const catalog = {
      [SITE_FONT_ASSET_KEYS.criticalStylesheet]: {
        objectKey: 'shared/fonts/realm-fonts-critical.111111111111.css',
        url: criticalUrl,
      },
      [SITE_FONT_ASSET_KEYS.extendedStylesheet]: {
        objectKey: 'shared/fonts/realm-fonts-extended.222222222222.css',
        url: extendedUrl,
      },
      [SITE_FONT_ASSET_KEYS.firstPaintFont]: {
        objectKey: 'shared/fonts/dosis/dosis.woff2',
        url: firstPaintUrl,
      },
    };

    expect(resolveSiteFontUrls(catalog)).toEqual({
      criticalStylesheetUrl: criticalUrl,
      extendedStylesheetUrl: extendedUrl,
      firstPaintFontUrl: firstPaintUrl,
    });

    getStaticCatalogAssetsMock.mockResolvedValueOnce(catalog);
    const html = renderToStaticMarkup(await RootLayout({ children: <div>ok</div> }));

    expect(html).toContain(`href="${firstPaintUrl}"`);
    expect(html).toContain(`href="${criticalUrl}"`);
    expect(html).toContain(`content="${extendedUrl}"`);
    expect(html).not.toContain(siteConfig.fonts.criticalStylesheetUrl);
    expect(html).not.toContain(siteConfig.fonts.extendedStylesheetUrl);
  });

  it('falls back cleanly to siteConfig.fonts sharedFontUrl defaults when catalog is empty', async () => {
    expect(resolveSiteFontUrls({})).toEqual({
      criticalStylesheetUrl: siteConfig.fonts.criticalStylesheetUrl,
      extendedStylesheetUrl: siteConfig.fonts.extendedStylesheetUrl,
      firstPaintFontUrl: siteConfig.fonts.firstPaintFontUrl,
    });

    getStaticCatalogAssetsMock.mockResolvedValueOnce({});
    const html = renderToStaticMarkup(await RootLayout({ children: <div>ok</div> }));

    expect(html).toContain(`href="${siteConfig.fonts.firstPaintFontUrl}"`);
    expect(html).toContain(`href="${siteConfig.fonts.criticalStylesheetUrl}"`);
    expect(html).toContain(`content="${siteConfig.fonts.extendedStylesheetUrl}"`);
  });
});
