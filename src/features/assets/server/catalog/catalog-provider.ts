import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { cache } from 'react';
import { readEnv } from '@/shared/config/env-provider';
import { parseCatalogSection, type ValidatedCatalogSection } from './catalog-validator';

const CATALOG_DIRECTORY = 'realm/catalog';
const DEFAULT_WORKS_PAGE_SIZE = 12;

const CATALOG_SECTIONS = ['home', 'works', 'collections', 'links', 'static-assets'] as const;
type CatalogSectionName = (typeof CATALOG_SECTIONS)[number];
type CatalogStatus = 'published' | 'draft' | 'hidden';

interface CatalogImageRecord {
  id: string;
  status?: CatalogStatus;
  title?: string;
  description?: string;
  alt?: string;
  objectKey?: string;
  width?: number;
  height?: number;
  tags?: string[];
  collection?: string;
  order?: number;
  date?: string;
}

export interface PublicCatalogImageRecord {
  id: string;
  title: string;
  description: string;
  alt: string;
  objectKey: string;
  width?: number;
  height?: number;
  tags: string[];
  collection?: string;
  order?: number;
  date?: string;
}

export interface PublicCatalogStaticAsset {
  objectKey: string;
  alt?: string;
  width?: number;
  height?: number;
}

interface CatalogCollectionsFile {
  collections?: Array<{
    slug: string;
    title?: string;
    description?: string;
    items?: CatalogImageRecord[];
  }>;
  items?: CatalogImageRecord[];
}

interface CatalogRelease {
  root: string;
  version: string;
  sections: Map<CatalogSectionName, Promise<ValidatedCatalogSection>>;
  staticAssets?: Promise<Record<string, PublicCatalogStaticAsset>>;
}

let activeRelease: CatalogRelease | undefined;

// Every request observes the atomic pointer. Only immutable version files stay cached.
const loadCurrentRelease = cache(async (): Promise<CatalogRelease> => {
  const root = readEnv('REALM_CATALOG_ROOT');
  if (!root || !path.isAbsolute(root)) {
    throw new Error('REALM_CATALOG_ROOT must name the absolute private media directory');
  }
  const location = readEnv('REALM_CATALOG_POINTER');
  if (!location || !path.isAbsolute(location)) {
    throw new Error('REALM_CATALOG_POINTER must name the absolute current Catalog pointer');
  }
  const pointer = JSON.parse(await readFile(/* turbopackIgnore: true */ location, 'utf-8')) as {
    version?: unknown;
  };
  if (typeof pointer?.version !== 'string' || !/^\d{8}T\d{6}Z$/.test(pointer.version)) {
    throw new Error('Catalog current.json does not contain a valid version pointer');
  }
  if (activeRelease?.root !== root || activeRelease.version !== pointer.version) {
    activeRelease = { root, version: pointer.version, sections: new Map() };
  }
  return activeRelease;
});

function readReleaseSection(release: CatalogRelease, section: CatalogSectionName) {
  const file = path.join(
    /* turbopackIgnore: true */ release.root,
    CATALOG_DIRECTORY,
    'versions',
    release.version,
    `${section}.json`,
  );
  return readFile(file, 'utf-8').then((text) => parseCatalogSection(section, text));
}

function loadReleaseSection(release: CatalogRelease, section: CatalogSectionName) {
  const existing = release.sections.get(section);
  if (existing) return existing;
  const pending = readReleaseSection(release, section).catch((error: unknown) => {
    release.sections.delete(section);
    throw error;
  });
  release.sections.set(section, pending);
  return pending;
}

async function loadSection(section: CatalogSectionName) {
  return loadReleaseSection(await loadCurrentRelease(), section);
}

export async function checkCatalogReady() {
  const release = await loadCurrentRelease();
  await Promise.all(CATALOG_SECTIONS.map((section) => loadReleaseSection(release, section)));
}

function isPublished(status?: CatalogStatus) {
  return (status || 'published') === 'published';
}

function sortByOrderDate<T extends { order?: number; date?: string }>(items: T[]) {
  return [...items].sort((left, right) => {
    const orderDelta = (left.order ?? 0) - (right.order ?? 0);
    if (orderDelta !== 0) {
      return orderDelta;
    }
    return (right.date || '').localeCompare(left.date || '');
  });
}

function toPublicImageRecord(record: CatalogImageRecord): PublicCatalogImageRecord | null {
  if (!isPublished(record.status) || !record.id || !record.objectKey) {
    return null;
  }

  return {
    id: record.id,
    title: record.title || '',
    description: record.description || '',
    alt: record.alt || '',
    objectKey: record.objectKey,
    width: record.width,
    height: record.height,
    tags: Array.isArray(record.tags) ? record.tags : [],
    collection: record.collection,
    order: record.order,
    date: record.date,
  };
}

function toPublishedImageRecords(records: CatalogImageRecord[]): PublicCatalogImageRecord[] {
  return records
    .map(toPublicImageRecord)
    .filter((item): item is PublicCatalogImageRecord => !!item);
}

function normalizeImageSection(section: unknown) {
  if (Array.isArray(section)) {
    return section as CatalogImageRecord[];
  }
  if (
    section &&
    typeof section === 'object' &&
    Array.isArray((section as { items?: unknown[] }).items)
  ) {
    return (section as { items: CatalogImageRecord[] }).items;
  }
  return [];
}

function paginate<T>(items: T[], page: number, pageSize = DEFAULT_WORKS_PAGE_SIZE) {
  const safePage = Number.isFinite(page) && page > 0 ? page : 1;
  const start = (safePage - 1) * pageSize;
  const end = start + pageSize;
  const total = items.length;
  return {
    items: items.slice(start, end),
    page: safePage,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getHomeAssets() {
  const section = await loadSection('home');
  return sortByOrderDate(toPublishedImageRecords(normalizeImageSection(section)));
}

export async function getWorksAssets(
  options: { page?: number; collection?: string; tag?: string } = {},
) {
  const section = await loadSection('works');
  let items = toPublishedImageRecords(normalizeImageSection(section));

  if (options.collection) {
    items = items.filter((item) => item.collection === options.collection);
  }
  if (options.tag) {
    items = items.filter((item) => item.tags.includes(options.tag as string));
  }

  return paginate(sortByOrderDate(items), options.page ?? 1);
}

export async function getCollectionAssets(slug: string, page = 1) {
  const section = await loadSection('collections');
  const normalized = section as CatalogCollectionsFile;
  let items: CatalogImageRecord[] = [];

  if (Array.isArray(normalized.collections)) {
    items = normalized.collections.find((collection) => collection.slug === slug)?.items || [];
  } else if (Array.isArray(normalized.items)) {
    items = normalized.items.filter((item) => item.collection === slug);
  }

  return paginate(sortByOrderDate(toPublishedImageRecords(items)), page);
}

export async function getLinkAssets() {
  const section = await loadSection('links');
  return sortByOrderDate(toPublishedImageRecords(normalizeImageSection(section)));
}

async function loadStaticAssets(release: CatalogRelease) {
  const section = (await loadReleaseSection(release, 'static-assets')) as {
    assets?: Record<string, CatalogImageRecord>;
  };
  const assets: Record<string, PublicCatalogStaticAsset> = {};

  for (const [key, record] of Object.entries(section.assets || {})) {
    if (record.objectKey) {
      assets[key] = {
        objectKey: record.objectKey,
        alt: record.alt,
        width: record.width,
        height: record.height,
      };
    }
  }
  return assets;
}

const emptyStaticAssets = {};

export async function getStaticCatalogAssets(): Promise<Record<string, PublicCatalogStaticAsset>> {
  if (!readEnv('REALM_CATALOG_ROOT')) return emptyStaticAssets;
  const release = await loadCurrentRelease();
  release.staticAssets ??= loadStaticAssets(release).catch((error: unknown) => {
    delete release.staticAssets;
    throw error;
  });
  return release.staticAssets;
}
