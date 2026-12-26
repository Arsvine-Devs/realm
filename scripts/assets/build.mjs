import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { casUrl, parseLogicalManifest } from '@arsvine/sdk/media';
import { toPosix, walkFiles } from './lib/filesystem.mjs';
import { processImageFile } from './lib/media-transform.mjs';
import { loadMetaSection, replaceSourceFields } from './lib/catalog-transform.mjs';
import { parseArgs, rewriteFontCssUrls, writeCasObject } from './lib/cas-bundle.mjs';
import { splitFontStylesheets } from '../lib/font-stylesheets.mjs';

const DEFAULT_WORKSPACE = path.join(process.cwd(), 'media-workspace');
const DEFAULT_DIST = path.join(process.cwd(), 'dist');

const IGNORED_GENERATED_FONT_FILES = new Set(['shared/fonts/manifest.json']);
const GENERATED_FONT_CSS_RE = /^shared\/fonts\/realm-fonts-[^/]+\.css$/;
const ALLOWED_FONT_BINARY_MIME_BY_EXT = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
};

const SITE_FONT_ASSET_KEYS = {
  criticalStylesheet: 'fontsCriticalCss',
  extendedStylesheet: 'fontsExtendedCss',
  firstPaintFont: 'fontsFirstPaint',
};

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

async function main() {
  const options = parseArgs(process.argv, {
    workspace: DEFAULT_WORKSPACE,
    dist: DEFAULT_DIST,
  });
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
  const fontCasAssets = new Map();
  const manifestEntries = [];
  const seenLogicalPaths = new Set();
  const publicPaths = new Set();
  let googleFontsPath = null;

  for (const filePath of publicFiles) {
    const relativePath = toPosix(path.relative(publicRoot, filePath));

    if (relativePath.startsWith('realm/images/')) {
      const imageResult = await processImageFile(filePath, relativePath);
      await writeCasObject(objectsRoot, manifestEntries, seenLogicalPaths, imageResult.buffer, {
        logicalPath: imageResult.objectKey,
        visibility: 'public',
        ext: imageResult.ext,
        mime: imageResult.mime,
      });
      publicPaths.add(imageResult.objectKey);
      assetMap.set(imageResult.sourceKey, imageResult);
      continue;
    }

    if (relativePath === 'shared/fonts/google-fonts.css') {
      googleFontsPath = filePath;
      continue;
    }

    if (relativePath.startsWith('shared/fonts/')) {
      if (
        IGNORED_GENERATED_FONT_FILES.has(relativePath) ||
        GENERATED_FONT_CSS_RE.test(relativePath)
      ) {
        continue;
      }
      const ext = path.extname(relativePath).toLowerCase().replace(/^\./, '');
      const mime = ALLOWED_FONT_BINARY_MIME_BY_EXT[ext];
      if (!mime) {
        throw new Error(`Unsupported font input under shared/fonts/: ${relativePath}`);
      }
      const bytes = await readFile(filePath);
      const entry = await writeCasObject(objectsRoot, manifestEntries, seenLogicalPaths, bytes, {
        logicalPath: relativePath,
        visibility: 'public',
        ext,
        mime,
      });
      publicPaths.add(relativePath);
      fontCasAssets.set(relativePath, {
        logicalPath: relativePath,
        url: casUrl(entry.sha256, ext),
        ext,
      });
    }
  }

  const generatedStaticAssets = {};
  if (googleFontsPath) {
    const layers = splitFontStylesheets(await readFile(googleFontsPath, 'utf8'));
    for (const { layer, body } of layers) {
      const rewritten = rewriteFontCssUrls(body, fontCasAssets);
      const digest = createHash('sha256').update(rewritten.css).digest('hex').slice(0, 12);
      const logicalPath = `shared/fonts/realm-fonts-${layer}.${digest}.css`;
      await writeCasObject(
        objectsRoot,
        manifestEntries,
        seenLogicalPaths,
        Buffer.from(rewritten.css, 'utf8'),
        {
          logicalPath,
          visibility: 'public',
          ext: 'css',
          mime: 'text/css',
        },
      );
      publicPaths.add(logicalPath);
      if (layer === 'critical') {
        generatedStaticAssets[SITE_FONT_ASSET_KEYS.criticalStylesheet] = {
          objectKey: logicalPath,
        };
        if (rewritten.firstPaintLogicalPath) {
          generatedStaticAssets[SITE_FONT_ASSET_KEYS.firstPaintFont] = {
            objectKey: rewritten.firstPaintLogicalPath,
          };
        }
      } else if (layer === 'extended') {
        generatedStaticAssets[SITE_FONT_ASSET_KEYS.extendedStylesheet] = {
          objectKey: logicalPath,
        };
      }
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
  const hasStaticSources = await stat(staticSourcesPath)
    .then((entry) => entry.isFile())
    .catch(() => false);
  if (!hasStaticSources) {
    throw new Error(
      `Missing required static asset manifest: ${toPosix(path.relative(workspaceRoot, staticSourcesPath))}. Create _meta/realm/static-asset-sources.json before running pnpm assets:build.`,
    );
  }

  const staticSources = await loadMetaSection(metaRoot, 'static-asset-sources');
  if (!staticSources || typeof staticSources !== 'object' || Array.isArray(staticSources)) {
    throw new Error('Invalid _meta/realm/static-asset-sources.json: expected a JSON object.');
  }
  transformedSections['static-assets'] = replaceSourceFields(
    {
      assets: Object.fromEntries(
        Object.entries(staticSources).map(([key, source]) => [key, { source }]),
      ),
    },
    assetMap,
    seenIds,
  );

  for (const [key, entry] of Object.entries(generatedStaticAssets)) {
    if (key in transformedSections['static-assets'].assets) {
      throw new Error(`Duplicate static asset key: ${key}`);
    }
    transformedSections['static-assets'].assets[key] = entry;
  }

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
    await writeCasObject(objectsRoot, manifestEntries, seenLogicalPaths, jsonBytes, {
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
