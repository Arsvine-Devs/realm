import { parseAcceptLanguage, resolveLocale } from '@arsvine/web-kit/i18n';
import { defaultLocale, isLocale, locales, type Locale } from '@/shared/contracts/locale';

const BYPASS_PREFIXES = [
  '/api',
  // Platform surface & risk carriers (mark.svg, theme.css, pulse, dl/*) are owned by
  // Caddy + runtime-gateway and must never be redirected under /<locale>/_a/*.
  '/_a',
  '/_next',
  '/media',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/icons',
  '/fonts',
  '/images',
  '/decor',
  '/music',
  '/robots.txt',
  '/sitemap.xml',
  '/rss.xml',
];

export const LOCALE_PATH_PATTERN = /^[a-z]{2}(-[A-Za-z]{2,4})?$/;

export function shouldBypassLocaleProxy(pathname: string): boolean {
  return (
    BYPASS_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)) ||
    /\.[a-z0-9]+$/i.test(pathname)
  );
}

export function pickLocaleFromAcceptLanguage(acceptLanguage: string | null): Locale {
  if (!acceptLanguage) return defaultLocale;
  return resolveLocale(parseAcceptLanguage(acceptLanguage), locales, defaultLocale).locale;
}

export function coerceCookieLocale(value: string | undefined): Locale | undefined {
  if (!value) return undefined;
  const normalized = value.trim();
  if (isLocale(normalized)) return normalized;
  switch (normalized.toLowerCase()) {
    case 'zh':
    case 'zh-cn':
    case 'zh-hans':
      return 'zh-CN';
    case 'zh-tw':
    case 'zh-hk':
    case 'zh-hant':
      return 'zh-TW';
    case 'en':
    case 'en-us':
    case 'en-gb':
      return 'en';
    default:
      return undefined;
  }
}
