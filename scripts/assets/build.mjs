import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseLogicalManifest } from '@arsvine/sdk/media';
import { toPosix, walkFiles } from './lib/filesystem.mjs';
import { processImageFile } from './lib/media-transform.mjs';
import { loadMetaSection, replaceSourceFields } from './lib/catalog-transform.mjs';
import { splitFontStylesheets } from '../lib/font-stylesheets.mjs';

const DEFAULT_WORKSPACE = path.join(process.cwd(), 'media-workspace');
const DEFAULT_DIST = path.join(process.cwd(), 'dist');
const VALID_ENVS = new Set(['production', 'preview']);

const FONT_MIME_BY_EXT = {
  css: 'text/css',
  otf: 'font/otf',
  ttf: 'font/ttf',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

function parseArgs(argv) {
  const options = {
    workspace: DEFAULT_WORKSPACE,
    dist: DEFAULT_DIST,
    env: 'production',
  };

  for (let index = 2; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--workspace') {
      options.workspace = path.resolve(argv[index + 1]);
      index += 1;
    } else if (arg === '--dist') {
      options.dist = path.resolve(argv[index + 1]);
      index += 1;
    } else if (arg === '--env') {
      options.env = argv[index + 1];
      index += 1;
    }
  }

  if (!VALID_ENVS.has(options.env)) {
    throw new Error(`Invalid --env value: ${options.env} (expected production or preview)`);
  }

  return options;
}

function timestampRevision() {
  return new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function collectReferencedObjectKeys(record, keys) {
  if (!record || typeof record !== 'object') return;
  if (typeof record.objectKey === 'string') keys.add(record.objectKey);
  for (const value of Object.values(record)) {
    collectReferencedObjectKeys(value, keys);
  }
}

async function writeCasObject(objectsRoot, manifestEntries, buffer, descriptor) {
  if (buffer.length === 0) {
    throw new Error(`Refusing to emit empty CAS object: ${descriptor.logicalPath}`);
  }
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const objectDir = path.join(objectsRoot, descriptor.visibility, sha256.slice(0, 2));
  const objectPath = path.join(objectDir, sha256);
  await mkdir(objectDir, { recursive: true });
  await writeFile(objectPath, buffer);
  manifestEntries.push({
    logicalPath: descriptor.logicalPath,
    sha256,
    size: buffer.length,
    mime: descriptor.mime,
    ext: descriptor.ext,
    visibility: descriptor.visibility,
  });
}

async function main() {
  const options = parseArgs(process.argv);
  const workspaceRoot = options.workspace;
  const publicRoot = path.join(workspaceRoot, 'public-root');
  const metaRoot = path.join(workspaceRoot, '_meta', 'realm');
  const bundleRoot = path.join(options.dist, 'cas-bundle');
  const objectsRoot = path.join(bundleRoot, 'objects');
  const revision = timestampRevision();

  await rm(bundleRoot, { recursive: true, force: true });
  await mkdir(objectsRoot, { recursive: true });

  const publicFiles = (await walkFiles(publicRoot)).sort();
  const assetMap = new Map();
  const manifestEntries = [];
  const publicPaths = new Set();

  for (const filePath of publicFiles) {
    const relativePath = toPosix(path.relative(publicRoot, filePath));
    if (relativePath === 'shared/fonts/google-fonts.css') {
      const layers = splitFontStylesheets(await readFile(filePath, 'utf8'));
      for (const { filename, body } of layers) {
        const logicalPath = `shared/fonts/${filename}`;
        await writeCasObject(objectsRoot, manifestEntries, Buffer.from(body, 'utf8'), {
          logicalPath,
          visibility: 'public',
          ext: 'css',
          mime: 'text/css',
        });
        publicPaths.add(logicalPath);
      }
      continue;
    }

    if (relativePath.startsWith('realm/images/')) {
      const imageResult = await processImageFile(filePath, relativePath);
      await writeCasObject(objectsRoot, manifestEntries, imageResult.buffer, {
        logicalPath: imageResult.objectKey,
        visibility: 'public',
        ext: imageResult.ext,
        mime: imageResult.mime,
      });
      publicPaths.add(imageResult.objectKey);
      assetMap.set(imageResult.sourceKey, imageResult);
      continue;
    }

    if (relativePath.startsWith('shared/fonts/')) {
      const ext = path.extname(relativePath).toLowerCase().replace(/^\./, '');
      const mime = FONT_MIME_BY_EXT[ext] ?? 'application/octet-stream';
      const bytes = await readFile(filePath);
      await writeCasObject(objectsRoot, manifestEntries, bytes, {
        logicalPath: relativePath,
        visibility: 'public',
        ext,
        mime,
      });
      publicPaths.add(relativePath);
    }
  }

  const seenIds = new Set();
  const sections = ['home', 'works', 'collections', 'links'];
  const transformedSections = {};

  for (const sectionName of sections) {
    const loadedSection = await loadMetaSection(metaRoot, sectionName);
    transformedSections[sectionName] = replaceSourceFields(loadedSection, assetMap, seenIds);
  }

  const staticSourcesPath = path.join(metaRoot, 'static-asset-sources.json');
  if (
    await stat(staticSourcesPath)
      .then(() => true)
      .catch(() => false)
  ) {
    const staticSources = await loadMetaSection(metaRoot, 'static-asset-sources');
    transformedSections['static-assets'] = replaceSourceFields(
      {
        assets: Object.fromEntries(
          Object.entries(staticSources).map(([key, source]) => [key, { source }]),
        ),
      },
      assetMap,
      seenIds,
    );
  }

  transformedSections['static-assets'] ??= { assets: {} };

  const referencedKeys = new Set();
  for (const sectionValue of Object.values(transformedSections)) {
    collectReferencedObjectKeys(sectionValue, referencedKeys);
  }
  for (const key of referencedKeys) {
    if (!publicPaths.has(key)) {
      throw new Error(`Catalog references missing public CAS object: ${key}`);
    }
  }

  for (const [sectionName, sectionValue] of Object.entries(transformedSections)) {
    const jsonBytes = Buffer.from(`${JSON.stringify(sectionValue, null, 2)}\n`, 'utf8');
    await writeCasObject(objectsRoot, manifestEntries, jsonBytes, {
      logicalPath: `catalog/${sectionName}.json`,
      visibility: 'private',
      ext: 'json',
      mime: 'application/json',
    });
  }

  const manifest = parseLogicalManifest({
    scope: 'realm',
    env: options.env,
    revision,
    entries: manifestEntries,
  });

  await writeFile(
    path.join(bundleRoot, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );

  console.log(`[assets] revision=${revision} env=${options.env}`);
  console.log(`[assets] entries=${manifest.entries.length}`);
  console.log(`[assets] bundle=${toPosix(path.relative(process.cwd(), bundleRoot))}`);
}

main().catch((error) => {
  console.error('[assets] FAILED:', error instanceof Error ? error.message : error);
  process.exit(1);
});
