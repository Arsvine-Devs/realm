import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { CSSProperties, ReactNode } from 'react';
import { platformConfig } from '@arsvine/sdk/topology';
import { SURFACE_STYLE_HREF } from '@arsvine/web-kit/surface';

import '@/app/styles/globals.scss';
// Segment-level not-found CSS is part of every route resource graph. Consume
// it in the stable root so Next does not emit a preload-only stylesheet.
import '@/features/navigation/styles/NotFoundPage.module.scss';
import DocumentBootstrapScript from '@/app/providers/DocumentBootstrapScript';
import DeferredFontStyles from '@/app/providers/DeferredFontStyles';
import LocaleClientProviders from '@/app/providers/LocaleClientProviders';
import { htmlLangMap, resolveLocale, ROUTE_LOCALE_HEADER } from '@/shared/contracts/locale';
import { resolveSiteFontUrls, siteConfig, getSiteUrl } from '@/shared/config/site';
import { buildDocumentBootstrapScript } from '@/shared/lib/document-bootstrap';
import { getStaticCatalogAssets } from '@/features/assets/server/catalog/catalog-provider';
import {
  SHELL_DECORATION_PROPERTIES,
  SITE_IMAGE_FALLBACKS,
} from '@/features/assets/contracts/site-assets';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: siteConfig.metaTitle,
  description: siteConfig.metaDescription,
  icons: {
    icon: [
      { url: '/favicon.ico', type: 'image/x-icon' },
      { url: '/icons/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
  manifest: '/icons/site.webmanifest',
  openGraph: {
    siteName: siteConfig.name,
    images: [`${getSiteUrl()}${siteConfig.assets.ogImage}`],
  },
  twitter: {
    card: 'summary',
    images: [`${getSiteUrl()}${siteConfig.assets.twitterImage}`],
  },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const locale = resolveLocale(requestHeaders.get(ROUTE_LOCALE_HEADER));
  const catalog = await getStaticCatalogAssets().catch(() => null);
  const fontUrls = resolveSiteFontUrls(catalog);
  const assetUrls = Object.fromEntries(
    [
      ...new Set([
        ...Object.keys(SHELL_DECORATION_PROPERTIES),
        ...Object.keys(SITE_IMAGE_FALLBACKS),
      ]),
    ].flatMap((key) => {
      const asset = catalog?.[key];
      return asset ? [[key, asset.url]] : [];
    }),
  );
  const assets = Object.fromEntries(
    Object.keys(SITE_IMAGE_FALLBACKS)
      .filter((key) => assetUrls[key])
      .map((key) => [key, assetUrls[key]]),
  );
  const decorationStyles = Object.fromEntries(
    Object.entries(SHELL_DECORATION_PROPERTIES)
      .filter(([key]) => assetUrls[key])
      .map(([key, property]) => [property, `url("${assetUrls[key]}")`]),
  ) as CSSProperties;
  return (
    <html
      lang={htmlLangMap[locale]}
      data-scroll-behavior="smooth"
      style={decorationStyles}
      suppressHydrationWarning
    >
      <head>
        <link rel="stylesheet" href={SURFACE_STYLE_HREF} />
        <link
          href={fontUrls.firstPaintFontUrl}
          rel="preload"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          href={fontUrls.criticalStylesheetUrl}
          rel="stylesheet"
          crossOrigin="anonymous"
          referrerPolicy="strict-origin-when-cross-origin"
        />
        <DocumentBootstrapScript script={buildDocumentBootstrapScript()} />
        <script
          async
          defer
          src={`${platformConfig.media.origin}/sdk/beacon.js`}
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <DeferredFontStyles href={fontUrls.extendedStylesheetUrl} />
        <LocaleClientProviders assets={assets}>{children}</LocaleClientProviders>
      </body>
    </html>
  );
}
