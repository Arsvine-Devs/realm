const withBundleAnalyzer = require('@next/bundle-analyzer')({
  enabled: process.env.ANALYZE === 'true',
});
const createNextIntlPlugin = require('next-intl/plugin');

const withNextIntl = createNextIntlPlugin('./src/app/i18n/request.ts');

const noindexHeaders = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }];

const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://cdn.arsvine.com",
      "style-src 'self' 'unsafe-inline' https://cdn.arsvine.com",
      "img-src 'self' data: blob: https://cdn.arsvine.com https://avatars.fastly.steamstatic.com https://shared.fastly.steamstatic.com https://avatars.githubusercontent.com",
      "media-src 'self' blob: https://cdn.arsvine.com",
      "font-src 'self' data: https://cdn.arsvine.com",
      "connect-src 'self' https://cdn.arsvine.com",
      "worker-src 'self' blob:",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
  },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: true,
  poweredByHeader: false,
  output: 'standalone',
  experimental: { isrFlushToDisk: false },
  cacheMaxMemorySize: 16 * 1024 * 1024,
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/api/:path*', headers: noindexHeaders },
      { source: '/_a/:path*', headers: noindexHeaders },
      { source: '/access/:path*', headers: noindexHeaders },
      { source: '/access', headers: noindexHeaders },
      { source: '/:locale/access/:path*', headers: noindexHeaders },
      { source: '/:locale/access', headers: noindexHeaders },
    ];
  },
};

module.exports = withBundleAnalyzer(withNextIntl(nextConfig));
