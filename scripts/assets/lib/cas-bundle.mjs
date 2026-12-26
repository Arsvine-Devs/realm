import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const VALID_ENVS = new Set(['production', 'preview']);
const NESTED_REL_PATH_RE = /^(?:[a-zA-Z0-9._-]+\/)*[a-zA-Z0-9._-]+$/;
const FONT_FACE_RE = /@font-face\s*\{[^}]+\}/g;
const CSS_URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)/g;
const LATIN_UNICODE_RANGE_RE = /U\+0000-00FF/i;

function readOptionValue(argv, index, flag) {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

export function parseArgs(argv, defaults) {
  const options = {
    workspace: defaults.workspace,
    dist: defaults.dist,
    env: 'production',
  };

  for (let index = 2; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--workspace') {
      options.workspace = path.resolve(readOptionValue(argv, index, arg));
      index += 1;
    } else if (arg === '--dist') {
      options.dist = path.resolve(readOptionValue(argv, index, arg));
      index += 1;
    } else if (arg === '--env') {
      options.env = readOptionValue(argv, index, arg);
      index += 1;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (!VALID_ENVS.has(options.env)) {
    throw new Error(`Invalid --env value: ${options.env} (expected production or preview)`);
  }

  return options;
}

function assertValidLogicalPath(logicalPath) {
  if (
    typeof logicalPath !== 'string' ||
    !NESTED_REL_PATH_RE.test(logicalPath) ||
    logicalPath.split('/').some((seg) => seg === '.' || seg === '..')
  ) {
    throw new Error(`Invalid CAS logicalPath: ${logicalPath}`);
  }
}

export async function writeCasObject(
  objectsRoot,
  manifestEntries,
  seenLogicalPaths,
  buffer,
  descriptor,
) {
  assertValidLogicalPath(descriptor.logicalPath);
  if (buffer.length === 0) {
    throw new Error(`Refusing to emit empty CAS object: ${descriptor.logicalPath}`);
  }
  if (seenLogicalPaths.has(descriptor.logicalPath)) {
    throw new Error(`Duplicate CAS logicalPath: ${descriptor.logicalPath}`);
  }
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const objectDir = path.join(objectsRoot, descriptor.visibility, sha256.slice(0, 2));
  const objectPath = path.join(objectDir, sha256);
  await mkdir(objectDir, { recursive: true });
  await writeFile(objectPath, buffer);
  const entry = {
    logicalPath: descriptor.logicalPath,
    sha256,
    size: buffer.length,
    mime: descriptor.mime,
    ext: descriptor.ext,
    visibility: descriptor.visibility,
  };
  seenLogicalPaths.add(descriptor.logicalPath);
  manifestEntries.push(entry);
  return entry;
}

function resolveFontReference(rawRef, fontCasAssets) {
  const trimmed = rawRef.trim();
  if (
    !trimmed ||
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ||
    trimmed.startsWith('/') ||
    trimmed.includes('\\')
  ) {
    throw new Error(`Unsupported font stylesheet URL reference: ${rawRef}`);
  }
  const normalized = path.posix.normalize(path.posix.join('shared/fonts', trimmed));
  if (!normalized.startsWith('shared/fonts/') || normalized === 'shared/fonts/') {
    throw new Error(`Font stylesheet URL escapes shared/fonts/: ${rawRef}`);
  }
  const asset = fontCasAssets.get(normalized);
  if (!asset) {
    throw new Error(`Font stylesheet references missing font asset: ${normalized}`);
  }
  return asset;
}

export function rewriteFontCssUrls(css, fontCasAssets) {
  let latinFirstPaintLogicalPath;
  let fallbackFirstPaintLogicalPath;

  const rewrittenCss = css.replace(FONT_FACE_RE, (block) => {
    const isLatinBlock = LATIN_UNICODE_RANGE_RE.test(block);
    return block.replace(CSS_URL_RE, (_match, doubleQuoted, singleQuoted, unquoted) => {
      const rawRef = doubleQuoted ?? singleQuoted ?? unquoted ?? '';
      const asset = resolveFontReference(rawRef, fontCasAssets);
      if (asset.ext === 'woff2') {
        fallbackFirstPaintLogicalPath ??= asset.logicalPath;
        if (isLatinBlock && !latinFirstPaintLogicalPath) {
          latinFirstPaintLogicalPath = asset.logicalPath;
        }
      }
      return `url(${asset.url})`;
    });
  });

  return {
    css: rewrittenCss,
    firstPaintLogicalPath: latinFirstPaintLogicalPath ?? fallbackFirstPaintLogicalPath,
  };
}
