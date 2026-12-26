import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { casUrl, parseLogicalManifest, resolveLogicalAsset } from '@arsvine/sdk/media';

const execFileAsync = promisify(execFile);

describe('assets build script (CAS bundle)', () => {
  it('emits a zero-version CAS upload bundle ready for webctl publish-manifest and drops publish.mjs', async () => {
    await expect(
      access(path.join(process.cwd(), 'scripts', 'assets', 'publish.mjs')),
    ).rejects.toMatchObject({
      code: 'ENOENT',
    });

    const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'arsvine-assets-'));
    const workspaceRoot = path.join(tempRoot, 'media-workspace');
    const distRoot = path.join(tempRoot, 'dist');
    const fontWorkspace = path.join(workspaceRoot, 'public-root', 'shared', 'fonts');

    try {
      await mkdir(
        path.join(workspaceRoot, 'public-root', 'realm', 'images', 'post', '2026', '07', '08'),
        { recursive: true },
      );
      await mkdir(path.join(workspaceRoot, '_meta', 'realm'), { recursive: true });
      await mkdir(path.join(fontWorkspace, 'dosis'), { recursive: true });
      await writeFile(
        path.join(fontWorkspace, 'google-fonts.css'),
        [
          "@font-face { font-family: 'Dosis'; src: url(./dosis/dosis.woff2); }",
          "@font-face { font-family: 'Noto Sans SC'; src: url(./noto-sans.woff2); }",
        ].join('\n'),
      );
      await writeFile(path.join(fontWorkspace, 'dosis', 'dosis.woff2'), Buffer.from('woff2-demo'));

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
            'posts/arsvine-realm-screenshot-1.png':
              'public-root/realm/images/post/2026/07/08/demo.png',
            'posts/arsvine-realm-screenshot-2.png':
              'public-root/realm/images/post/2026/07/08/demo.png',
          },
          null,
          2,
        ),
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

      const criticalEntry = manifest.entries.find((e) =>
        /^shared\/fonts\/realm-fonts-critical\.[a-f0-9]{12}\.css$/.test(e.logicalPath),
      );
      const extendedEntry = manifest.entries.find((e) =>
        /^shared\/fonts\/realm-fonts-extended\.[a-f0-9]{12}\.css$/.test(e.logicalPath),
      );
      expect(criticalEntry).toMatchObject({ visibility: 'public', ext: 'css', mime: 'text/css' });
      expect(extendedEntry).toMatchObject({ visibility: 'public', ext: 'css', mime: 'text/css' });
      expect(
        manifest.entries.find((e) => e.logicalPath === 'shared/fonts/google-fonts.css'),
      ).toBeUndefined();
      expect(
        manifest.entries.find((e) => e.logicalPath === 'shared/fonts/dosis/dosis.woff2'),
      ).toMatchObject({ visibility: 'public', ext: 'woff2', mime: 'font/woff2' });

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
      expect(criticalCss).toContain('Dosis');
      expect(extendedCss).toContain('Noto Sans SC');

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
      ]);
      expect(staticAssets.assets['posts/arsvine-realm-screenshot-1.png'].objectKey).toBe(
        imageEntry!.logicalPath,
      );
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });
});
