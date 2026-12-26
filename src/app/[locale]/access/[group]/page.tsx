import { cookies } from 'next/headers';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import AccessPage from '@/features/blog/ui/blog/AccessPage';
import { getAccessGrantCookieName, verifyAccessGrant } from '@/shared/lib/content/access-grant';
import { normalizeNextPath } from '@/shared/lib/content/access-api';
import { loadMessages } from '@/app/i18n/data';
import type { Locale } from '@/app/i18n/config';
import { localizedMetadata } from '@/app/metadata';

const SAFE_GROUP_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export const dynamic = 'force-dynamic';
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale; group: string }>;
}): Promise<Metadata> {
  const { locale, group } = await params;
  const messages = await loadMessages(locale);
  return localizedMetadata(
    locale,
    `/access/${group}`,
    (messages.pages as Record<string, { title?: string; description?: string }>).access ?? {},
    { robots: { index: false, follow: false } },
  );
}

export default async function Access({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale; group: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const { locale, group } = await params;
  const { next } = await searchParams;
  const normalizedGroup = group.trim();
  if (!SAFE_GROUP_PATTERN.test(normalizedGroup)) notFound();
  const nextPath = typeof next === 'string' ? normalizeNextPath(next) : `/${locale}/content#blog`;
  const grant = (await cookies()).get(getAccessGrantCookieName())?.value;
  if (await verifyAccessGrant(grant, normalizedGroup)) redirect(nextPath);
  return <AccessPage locale={locale} group={normalizedGroup} nextPath={nextPath} />;
}
