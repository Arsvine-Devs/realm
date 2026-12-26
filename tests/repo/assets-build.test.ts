import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { casUrl, parseLogicalManifest, resolveLogicalAsset } from '@arsvine/sdk/media';
import { writeCasObject } from '../../scripts/assets/lib/cas-bundle.mjs';

const execFileAsync = promisify(execFile);

async function createMinimalWorkspace(tempRoot: string) {
  const workspaceRoot = path.join(tempRoot, 'media-workspace');
  const distRoot = path.join(tempRoot, 'dist');
  const fontWorkspace = path.join(workspaceRoot, 'public-root', 'shared', 'fonts');

  await mkdir(
    path.join(workspaceRoot, 'public-root', 'realm', 'images', 'post', '2026', '07', '08'),
    { recursive: true },
  );
  await mkdir(path.join(workspaceRoot, '_meta', 'realm'), { recursive: true });
  await mkdir(path.join(fontWorkspace, 'dosis'), { recursive: true });

  await writeFile(
    path.join(fontWorkspace, 'google-fonts.css'),
    [
      "@font-face { font-family: 'Dosis'; src: url('./dosis/dosis-ext.woff2') format('woff2'); unicode-range: U+0100-02BA; }",
      "@font-face { font-family: 'Dosis'; src: url(./dosis/dosis.woff2) format('woff2'); unicode-range: U+0000-00FF; }",
      '@font-face { font-family: "Noto Sans SC"; src: url("./noto-sans.woff2") format(\'woff2\'); }',
    ].join('\n'),
  );
  await writeFile(path.join(fontWorkspace, 'dosis', 'dosis-ext.woff2'), Buffer.from('woff2-ext'));
  await writeFile(path.join(fontWorkspace, 'dosis', 'dosis.woff2'), Buffer.from('woff2-demo'));
  await writeFile(path.join(fontWorkspace, 'noto-sans.woff2'), Buffer.from('woff2-noto'));

  const imagePath = path.join(
    workspaceRoot,
    'public-root',
    'realm',
    'images',
    'post',
    '2026',
    '07',
    '08',
    'demo.png',
  );

  await sharp({
    create: {
      width: 10,
      height: 10,
      channels: 4,
      background: { r: 255, g: 0, b: 0, alpha: 1 },
    },
  })
    .png()
    .toFile(imagePath);

  await writeFile(
    path.join(workspaceRoot, '_meta', 'realm', 'home.json'),
    JSON.stringify([], null, 2),
  );
  await writeFile(
    path.join(workspaceRoot, '_meta', 'realm', 'works.json'),
    JSON.stringify(
      [
        {
          id: 'demo-work',
          status: 'published',
          title: 'Demo Work',
          description: 'Demo Description',
          alt: 'Demo Alt',
          source: 'public-root/realm/images/post/2026/07/08/demo.png',
          tags: ['demo'],
          collection: 'alpha',
          order: 1,
          date: '2026-07-08',
        },
      ],
      null,
      2,
    ),
  );
  await writeFile(
    path.join(workspaceRoot, '_meta', 'realm', 'collections.json'),
    JSON.stringify({ collections: [] }, null, 2),
  );
  await writeFile(
    path.join(workspaceRoot, '_meta', 'realm', 'links.json'),
    JSON.stringify([], null, 2),
  );
  await writeFile(
    path.join(workspaceRoot, '_meta', 'realm', 'static-asset-sources.json'),
    JSON.stringify(
      {
        'posts/arsvine-realm-screenshot-1.png': 'public-root/realm/images/post/2026/07/08/demo.png',
        'posts/arsvine-realm-screenshot-2.png': 'public-root/realm/images/post/2026/07/08/demo.png',
      },
      null,
      2,
    ),
  );

  return { workspaceRoot, distRoot, fontWorkspace };
}

describe('assets build script (CAS bundle)', () => {
  it('emits a zero-version CAS bundle with rewritten CAS font CSS, static font keys, and ignores dotfiles/generated artifacts', async () => {
    await expect(
      access(path.join(process.cwd(), 'scripts', 'assets', 'publish.mjs')),
    ).rejects.toMatchObject({
      code: 'ENOENT',
    });

    const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'arsvine-assets-'));

    try {
      const { workspaceRoot, distRoot, fontWorkspace } = await createMinimalWorkspace(tempRoot);

      // Dotfiles and pre-existing staging/generated outputs must not break or duplicate entries.
      await writeFile(path.join(fontWorkspace, '.gitignore'), '*\n!.gitignore\n');
      await writeFile(path.join(fontWorkspace, '.DS_Store'), Buffer.from('ds-store'));
      await writeFile(path.join(fontWorkspace, 'manifest.json'), JSON.stringify({ fontFiles: 3 }));
      await writeFile(
        path.join(fontWorkspace, 'realm-fonts-critical.570a4ecb7a9d.css'),
        '/* stale generated critical css */\n',
      );
      await writeFile(
        path.join(fontWorkspace, 'realm-fonts-extended.0461ba9d448a.css'),
        '/* stale generated extended css */\n',
      );

      await execFileAsync(
        process.execPath,
        [
          'scripts/assets/build.mjs',
          '--workspace',
          workspaceRoot,
          '--dist',
          distRoot,
          '--env',
          'production',
        ],
        { cwd: process.cwd() },
      );

      const bundleRoot = path.join(distRoot, 'cas-bundle');
      const rawManifest = JSON.parse(
        await readFile(path.join(bundleRoot, 'manifest.json'), 'utf8'),
      ) as Record<string, unknown>;

      expect('version' in rawManifest).toBe(false);
      const manifest = parseLogicalManifest(rawManifest);
      expect(manifest.scope).toBe('realm');
      expect(manifest.env).toBe('production');
      expect(manifest.revision).toMatch(/^\d{8}T\d{6}Z$/);

      const logicalPaths = manifest.entries.map((entry) => entry.logicalPath);
      expect(new Set(logicalPaths).size).toBe(logicalPaths.length);
      expect(logicalPaths.some((p) => p.includes('.gitignore') || p.includes('.DS_Store'))).toBe(
        false,
      );
      expect(logicalPaths).not.toContain('shared/fonts/manifest.json');
      expect(logicalPaths).not.toContain('shared/fonts/google-fonts.css');
      expect(logicalPaths).not.toContain('shared/fonts/realm-fonts-critical.570a4ecb7a9d.css');
      expect(logicalPaths).not.toContain('shared/fonts/realm-fonts-extended.0461ba9d448a.css');

      for (const entry of manifest.entries) {
        const objectPath = path.join(
          bundleRoot,
          'objects',
          entry.visibility,
          entry.sha256.slice(0, 2),
          entry.sha256,
        );
        const bytes = await readFile(objectPath);
        expect(bytes.length).toBe(entry.size);
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.sha256);
      }

      const dosisExtEntry = manifest.entries.find(
        (e) => e.logicalPath === 'shared/fonts/dosis/dosis-ext.woff2',
      );
      const dosisEntry = manifest.entries.find(
        (e) => e.logicalPath === 'shared/fonts/dosis/dosis.woff2',
      );
      const notoEntry = manifest.entries.find(
        (e) => e.logicalPath === 'shared/fonts/noto-sans.woff2',
      );
      expect(dosisExtEntry).toMatchObject({
        visibility: 'public',
        ext: 'woff2',
        mime: 'font/woff2',
      });
      expect(dosisEntry).toMatchObject({ visibility: 'public', ext: 'woff2', mime: 'font/woff2' });
      expect(notoEntry).toMatchObject({ visibility: 'public', ext: 'woff2', mime: 'font/woff2' });

      const criticalEntry = manifest.entries.find((e) =>
        /^shared\/fonts\/realm-fonts-critical\.[a-f0-9]{12}\.css$/.test(e.logicalPath),
      );
      const extendedEntry = manifest.entries.find((e) =>
        /^shared\/fonts\/realm-fonts-extended\.[a-f0-9]{12}\.css$/.test(e.logicalPath),
      );
      expect(criticalEntry).toMatchObject({ visibility: 'public', ext: 'css', mime: 'text/css' });
      expect(extendedEntry).toMatchObject({ visibility: 'public', ext: 'css', mime: 'text/css' });

      const criticalCss = await readFile(
        path.join(
          bundleRoot,
          'objects',
          'public',
          criticalEntry!.sha256.slice(0, 2),
          criticalEntry!.sha256,
        ),
        'utf8',
      );
      const extendedCss = await readFile(
        path.join(
          bundleRoot,
          'objects',
          'public',
          extendedEntry!.sha256.slice(0, 2),
          extendedEntry!.sha256,
        ),
        'utf8',
      );
      expect(criticalCss).toContain(`url(${casUrl(dosisExtEntry!.sha256, 'woff2')})`);
      expect(criticalCss).toContain(`url(${casUrl(dosisEntry!.sha256, 'woff2')})`);
      expect(criticalCss).not.toMatch(/url\(\s*['"]?\.\//);
      expect(extendedCss).toContain(`url(${casUrl(notoEntry!.sha256, 'woff2')})`);
      expect(extendedCss).not.toMatch(/url\(\s*['"]?\.\//);

      const imageEntry = manifest.entries.find((e) =>
        /^realm\/images\/post\/2026\/07\/08\/demo\.[a-f0-9]{8}\.png$/.test(e.logicalPath),
      );
      expect(imageEntry).toMatchObject({ visibility: 'public', ext: 'png', mime: 'image/png' });

      const worksEntry = manifest.entries.find((e) => e.logicalPath === 'catalog/works.json');
      expect(worksEntry).toMatchObject({
        visibility: 'private',
        ext: 'json',
        mime: 'application/json',
      });
      const works = JSON.parse(
        await readFile(
          path.join(
            bundleRoot,
            'objects',
            'private',
            worksEntry!.sha256.slice(0, 2),
            worksEntry!.sha256,
          ),
          'utf8',
        ),
      ) as Array<{ objectKey: string }>;
      expect(works[0].objectKey).toBe(imageEntry!.logicalPath);
      expect(resolveLogicalAsset(manifest, works[0].objectKey)).toBe(
        casUrl(imageEntry!.sha256, imageEntry!.ext),
      );

      const staticAssetsEntry = manifest.entries.find(
        (e) => e.logicalPath === 'catalog/static-assets.json',
      );
      expect(staticAssetsEntry).toMatchObject({ visibility: 'private', ext: 'json' });
      const staticAssets = JSON.parse(
        await readFile(
          path.join(
            bundleRoot,
            'objects',
            'private',
            staticAssetsEntry!.sha256.slice(0, 2),
            staticAssetsEntry!.sha256,
          ),
          'utf8',
        ),
      ) as { assets: Record<string, { objectKey: string }> };
      expect(Object.keys(staticAssets.assets)).toEqual([
        'posts/arsvine-realm-screenshot-1.png',
        'posts/arsvine-realm-screenshot-2.png',
        'fontsCriticalCss',
        'fontsFirstPaint',
        'fontsExtendedCss',
      ]);
      expect(staticAssets.assets['posts/arsvine-realm-screenshot-1.png'].objectKey).toBe(
        imageEntry!.logicalPath,
      );
      expect(staticAssets.assets.fontsCriticalCss.objectKey).toBe(criticalEntry!.logicalPath);
      expect(staticAssets.assets.fontsExtendedCss.objectKey).toBe(extendedEntry!.logicalPath);
      expect(staticAssets.assets.fontsFirstPaint.objectKey).toBe(dosisEntry!.logicalPath);
      expect(resolveLogicalAsset(manifest, staticAssets.assets.fontsCriticalCss.objectKey)).toBe(
        casUrl(criticalEntry!.sha256, 'css'),
      );
      expect(resolveLogicalAsset(manifest, staticAssets.assets.fontsExtendedCss.objectKey)).toBe(
        casUrl(extendedEntry!.sha256, 'css'),
      );
      expect(resolveLogicalAsset(manifest, staticAssets.assets.fontsFirstPaint.objectKey)).toBe(
        casUrl(dosisEntry!.sha256, 'woff2'),
      );

      // Re-running build.mjs on the same workspace is idempotent.
      await execFileAsync(
        process.execPath,
        [
          'scripts/assets/build.mjs',
          '--workspace',
          workspaceRoot,
          '--dist',
          distRoot,
          '--env',
          'production',
        ],
        { cwd: process.cwd() },
      );
      const rerunManifest = parseLogicalManifest(
        JSON.parse(await readFile(path.join(bundleRoot, 'manifest.json'), 'utf8')) as unknown,
      );
      expect(rerunManifest.entries).toEqual(manifest.entries);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('rejects duplicate logicalPath writes immediately in writeCasObject', async () => {
    const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'arsvine-cas-dup-'));
    try {
      const entries: Array<Record<string, unknown>> = [];
      const seen = new Set<string>();
      await writeCasObject(tempRoot, entries, seen, Buffer.from('one'), {
        logicalPath: 'shared/fonts/dosis/dosis.woff2',
        visibility: 'public',
        ext: 'woff2',
        mime: 'font/woff2',
      });
      await expect(
        writeCasObject(tempRoot, entries, seen, Buffer.from('two'), {
          logicalPath: 'shared/fonts/dosis/dosis.woff2',
          visibility: 'public',
          ext: 'woff2',
          mime: 'font/woff2',
        }),
      ).rejects.toThrow(/duplicate.*logicalPath/i);
      expect(entries).toHaveLength(1);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('rejects invalid files under shared/fonts/, missing font references, and unknown/incomplete CLI flags', async () => {
    const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'arsvine-assets-guard-'));
    try {
      const { workspaceRoot, distRoot, fontWorkspace } = await createMinimalWorkspace(tempRoot);

      // Unknown CLI flag
      await expect(
        execFileAsync(
          process.execPath,
          ['scripts/assets/build.mjs', '--workspace', workspaceRoot, '--unknown-flag'],
          { cwd: process.cwd() },
        ),
      ).rejects.toThrow(/Unknown CLI argument/i);

      // Missing flag value
      await expect(
        execFileAsync(
          process.execPath,
          ['scripts/assets/build.mjs', '--workspace', '--env', 'production'],
          { cwd: process.cwd() },
        ),
      ).rejects.toThrow(/Missing value for --workspace/i);

      // Unsupported file inside shared/fonts/
      const strayFile = path.join(fontWorkspace, 'notes.txt');
      await writeFile(strayFile, 'stray');
      await expect(
        execFileAsync(
          process.execPath,
          ['scripts/assets/build.mjs', '--workspace', workspaceRoot, '--dist', distRoot],
          { cwd: process.cwd() },
        ),
      ).rejects.toThrow(/Unsupported font input/i);
      await rm(strayFile);

      // Missing font binary referenced by google-fonts.css
      await rm(path.join(fontWorkspace, 'noto-sans.woff2'));
      await expect(
        execFileAsync(
          process.execPath,
          ['scripts/assets/build.mjs', '--workspace', workspaceRoot, '--dist', distRoot],
          { cwd: process.cwd() },
        ),
      ).rejects.toThrow(/missing font asset/i);

      // Escaping relative url() reference inside google-fonts.css
      await writeFile(
        path.join(fontWorkspace, 'google-fonts.css'),
        [
          "@font-face { font-family: 'Dosis'; src: url(../realm/images/post/2026/07/08/demo.png); }",
          "@font-face { font-family: 'Noto Sans SC'; src: url(./dosis/dosis.woff2); }",
        ].join('\n'),
      );
      await expect(
        execFileAsync(
          process.execPath,
          ['scripts/assets/build.mjs', '--workspace', workspaceRoot, '--dist', distRoot],
          { cwd: process.cwd() },
        ),
      ).rejects.toThrow(/escapes shared\/fonts/i);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('fails loudly when required _meta/realm/static-asset-sources.json is missing', async () => {
    const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'arsvine-assets-missing-static-'));
    try {
      const { workspaceRoot, distRoot } = await createMinimalWorkspace(tempRoot);
      await rm(path.join(workspaceRoot, '_meta', 'realm', 'static-asset-sources.json'));

      await expect(
        execFileAsync(
          process.execPath,
          ['scripts/assets/build.mjs', '--workspace', workspaceRoot, '--dist', distRoot],
          { cwd: process.cwd() },
        ),
      ).rejects.toThrow(/static-asset-sources\.json/i);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });
});
