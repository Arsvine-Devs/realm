import { cache } from 'react';
import { casUrl, parseLogicalManifest, type LogicalManifestEntry } from '@arsvine/sdk/media';
import { NotProvisionedError } from '@arsvine/sdk/runtime';
import { getRuntimeClient, getRuntimeClientGeneration } from '@/shared/server/runtime';
import { parseCatalogSection, type ValidatedCatalogSection } from './catalog-validator';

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
  url: string;
  width?: number;
  height?: number;
  tags: string[];
  collection?: string;
  order?: number;
  date?: string;
}

export interface PublicCatalogStaticAsset {
  objectKey: string;
  url: string;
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
  generation: number;
  revision: string;
  sections: Map<CatalogSectionName, Promise<ValidatedCatalogSection>>;
  entries?: Promise<ReadonlyMap<string, LogicalManifestEntry>>;
  staticAssets?: Promise<Record<string, PublicCatalogStaticAsset>>;
}

let activeRelease: CatalogRelease | undefined;

function isNotProvisionedError(error: unknown): boolean {
  return (
    error instanceof NotProvisionedError ||
    (error instanceof Error && error.name === 'NotProvisionedError')
  );
}

// Every request observes the active manifest pointer. Immutable sections and CAS
// manifest entries stay cached in memory until the revision pointer switches.
const loadCurrentRelease = cache(async (): Promise<CatalogRelease> => {
  const generation = getRuntimeClientGeneration();
  const pointer = await getRuntimeClient().catalog.pointer();
  if (typeof pointer?.revision !== 'string' || !pointer.revision.trim()) {
    throw new Error('Catalog pointer does not contain a valid revision');
  }
  if (activeRelease?.generation !== generation || activeRelease.revision !== pointer.revision) {
    activeRelease = {
      generation,
      revision: pointer.revision,
      sections: new Map(),
    };
  }
  return activeRelease;
});

async function readReleaseEntries(
  release: CatalogRelease,
): Promise<ReadonlyMap<string, LogicalManifestEntry>> {
  const rawEntries = await getRuntimeClient().catalog.entries();
  const manifest = parseLogicalManifest({
    revision: release.revision,
    entries: rawEntries,
  });
  const byPath = new Map<string, LogicalManifestEntry>();
  for (const entry of manifest.entries) {
    if (byPath.has(entry.logicalPath)) {
      throw new Error(`Duplicate manifest logicalPath: ${entry.logicalPath}`);
    }
    byPath.set(entry.logicalPath, entry);
  }
  return byPath;
}

function loadReleaseEntries(
  release: CatalogRelease,
): Promise<ReadonlyMap<string, LogicalManifestEntry>> {
  release.entries ??= readReleaseEntries(release).catch((error: unknown) => {
    delete release.entries;
    throw error;
  });
  return release.entries;
}

function resolvePublicCasUrl(
  entries: ReadonlyMap<string, LogicalManifestEntry>,
  objectKey: string,
): string {
  const logicalPath = objectKey.replace(/^\/+/, '');
  const entry = entries.get(logicalPath);
  if (!entry) {
    throw new Error(`Catalog asset missing from manifest: ${logicalPath}`);
  }
  if (entry.visibility !== 'public') {
    throw new Error(`Catalog asset is not public: ${logicalPath}`);
  }
  return casUrl(entry.sha256, entry.ext);
}

async function readReleaseSection(section: CatalogSectionName): Promise<ValidatedCatalogSection> {
  const stream = await getRuntimeClient().catalog.readPrivate(`catalog/${section}.json`);
  return parseCatalogSection(section, stream.body.toString('utf8'));
}

function loadReleaseSection(
  release: CatalogRelease,
  section: CatalogSectionName,
): Promise<ValidatedCatalogSection> {
  const existing = release.sections.get(section);
  if (existing) return existing;
  const pending = readReleaseSection(section).catch((error: unknown) => {
    release.sections.delete(section);
    throw error;
  });
  release.sections.set(section, pending);
  return pending;
}

async function loadSectionWithEntries(section: CatalogSectionName) {
  const release = await loadCurrentRelease();
  const [data, entries] = await Promise.all([
    loadReleaseSection(release, section),
    loadReleaseEntries(release),
  ]);
  return { data, entries };
}

function collectSectionObjectKeys(
  section: CatalogSectionName,
  data: ValidatedCatalogSection,
): string[] {
  if (section === 'static-assets') {
    const assets = (data as { assets?: Record<string, CatalogImageRecord> }).assets ?? {};
    return Object.values(assets).flatMap((record) => (record.objectKey ? [record.objectKey] : []));
  }
  if (section === 'collections') {
    const normalized = data as CatalogCollectionsFile;
    const items = Array.isArray(normalized.collections)
      ? normalized.collections.flatMap((collection) => collection.items ?? [])
      : (normalized.items ?? []);
    return items.flatMap((record) => (record.objectKey ? [record.objectKey] : []));
  }
  return normalizeImageSection(data).flatMap((record) =>
    record.objectKey ? [record.objectKey] : [],
  );
}

export async function checkCatalogReady() {
  const release = await loadCurrentRelease();
  const [entries, ...sections] = await Promise.all([
    loadReleaseEntries(release),
    ...CATALOG_SECTIONS.map((section) => loadReleaseSection(release, section)),
  ]);
  for (const [index, section] of CATALOG_SECTIONS.entries()) {
    for (const objectKey of collectSectionObjectKeys(section, sections[index])) {
      resolvePublicCasUrl(entries, objectKey);
    }
  }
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

function toPublicImageRecord(
  record: CatalogImageRecord,
  entries: ReadonlyMap<string, LogicalManifestEntry>,
): PublicCatalogImageRecord | null {
  if (!isPublished(record.status) || !record.id || !record.objectKey) {
    return null;
  }

  return {
    id: record.id,
    title: record.title || '',
    description: record.description || '',
    alt: record.alt || '',
    objectKey: record.objectKey,
    url: resolvePublicCasUrl(entries, record.objectKey),
    width: record.width,
    height: record.height,
    tags: Array.isArray(record.tags) ? record.tags : [],
    collection: record.collection,
    order: record.order,
    date: record.date,
  };
}

function toPublishedImageRecords(
  records: CatalogImageRecord[],
  entries: ReadonlyMap<string, LogicalManifestEntry>,
): PublicCatalogImageRecord[] {
  return records
    .map((record) => toPublicImageRecord(record, entries))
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
  const { data, entries } = await loadSectionWithEntries('home');
  return sortByOrderDate(toPublishedImageRecords(normalizeImageSection(data), entries));
}

export async function getWorksAssets(
  options: { page?: number; collection?: string; tag?: string } = {},
) {
  const { data, entries } = await loadSectionWithEntries('works');
  let items = toPublishedImageRecords(normalizeImageSection(data), entries);

  if (options.collection) {
    items = items.filter((item) => item.collection === options.collection);
  }
  if (options.tag) {
    items = items.filter((item) => item.tags.includes(options.tag as string));
  }

  return paginate(sortByOrderDate(items), options.page ?? 1);
}

export async function getCollectionAssets(slug: string, page = 1) {
  const { data, entries } = await loadSectionWithEntries('collections');
  const normalized = data as CatalogCollectionsFile;
  let items: CatalogImageRecord[] = [];

  if (Array.isArray(normalized.collections)) {
    items = normalized.collections.find((collection) => collection.slug === slug)?.items || [];
  } else if (Array.isArray(normalized.items)) {
    items = normalized.items.filter((item) => item.collection === slug);
  }

  return paginate(sortByOrderDate(toPublishedImageRecords(items, entries)), page);
}

export async function getLinkAssets() {
  const { data, entries } = await loadSectionWithEntries('links');
  return sortByOrderDate(toPublishedImageRecords(normalizeImageSection(data), entries));
}

async function loadStaticAssets(release: CatalogRelease) {
  const [section, entries] = await Promise.all([
    loadReleaseSection(release, 'static-assets') as Promise<{
      assets?: Record<string, CatalogImageRecord>;
    }>,
    loadReleaseEntries(release),
  ]);
  const assets: Record<string, PublicCatalogStaticAsset> = {};

  for (const [key, record] of Object.entries(section.assets || {})) {
    if (record.objectKey) {
      assets[key] = {
        objectKey: record.objectKey,
        url: resolvePublicCasUrl(entries, record.objectKey),
        alt: record.alt,
        width: record.width,
        height: record.height,
      };
    }
  }
  return assets;
}

const emptyStaticAssets: Record<string, PublicCatalogStaticAsset> = Object.freeze({});

export async function getStaticCatalogAssets(): Promise<Record<string, PublicCatalogStaticAsset>> {
  let release: CatalogRelease;
  try {
    release = await loadCurrentRelease();
  } catch (error) {
    if (isNotProvisionedError(error)) {
      return emptyStaticAssets;
    }
    throw error;
  }

  release.staticAssets ??= loadStaticAssets(release).catch((error: unknown) => {
    delete release.staticAssets;
    throw error;
  });

  try {
    return await release.staticAssets;
  } catch (error) {
    if (isNotProvisionedError(error)) {
      return emptyStaticAssets;
    }
    throw error;
  }
}
