import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fontsCatalogUrl, sharedFontUrl } from '@arsvine/sdk/media';
import { coreOrigins, platformConfig, serviceOrigins } from '@/../config/site-config.mjs';
import { siteConfig } from '@/shared/config/site';

describe('canonical @arsvine/sdk topology and plugin contract', () => {
  it('exposes stable Arsvine origins including Realm, Ripple, MaaSP, API, and Status', () => {
    expect(serviceOrigins.realm).toBe('https://arsvine.com');
    expect(serviceOrigins.ripple).toBe('https://ripple.arsvine.com');
    expect(serviceOrigins.maasp).toBe('https://maasp.arsvine.com');
    expect(serviceOrigins.auth).toBe('https://auth.arsvine.com');
    expect(serviceOrigins.content).toBe('https://content.arsvine.com');
    expect(serviceOrigins.status).toBe('https://status.arsvine.com');
    expect(coreOrigins.api).toBe('https://api.arsvine.com');
    expect(platformConfig.media.casPrefix).toBe('/cas');
    expect(platformConfig.surface.markPath).toBe('/_a/mark.svg');
    expect(platformConfig.surface.stylePath).toBe('/_a/theme.css');
  });

  it('declares canonical zero-version site.yaml and pins @arsvine v0.0.9 packages', () => {
    const root = process.cwd();
    const siteYaml = readFileSync(path.join(root, 'site.yaml'), 'utf8');
    expect(siteYaml).not.toMatch(/^\s*version\s*:/m);
    expect(siteYaml).not.toMatch(/\bpostgres\b/);
    expect(siteYaml).toMatch(/preset:\s*next/);
    expect(siteYaml).toMatch(/baselineMetric:\s*total_visitors/);

    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.['@arsvine/site-config']).toBeUndefined();
    expect(pkg.dependencies?.['@arsvine/service-health']).toBeUndefined();
    expect(pkg.dependencies?.dotenv).toBeUndefined();
    expect(pkg.dependencies?.ioredis).toBeUndefined();
    expect(pkg.dependencies?.pg).toBeUndefined();
    expect(pkg.devDependencies?.['@types/pg']).toBeUndefined();
    expect(pkg.scripts?.['db:migrate']).toBeUndefined();
    expect(pkg.scripts?.['assets:publish']).toBeUndefined();
    expect(pkg.dependencies?.['@arsvine/sdk']).toContain('arsvine-sdk-0.0.9.tgz');
    expect(pkg.dependencies?.['@arsvine/web-kit']).toContain('arsvine-web-kit-0.0.9.tgz');
    expect(pkg.devDependencies?.['@arsvine/config']).toContain('arsvine-config-0.0.9.tgz');
    expect(pkg.scripts?.check).toContain('pnpm site:validate');
    expect(pkg.scripts?.check).toContain('pnpm archgate');

    expect(siteConfig.fonts.catalogUrl).toBe(fontsCatalogUrl());
    expect(siteConfig.fonts.criticalStylesheetUrl).toBe(
      sharedFontUrl('realm-fonts-critical.570a4ecb7a9d.css'),
    );
    expect(siteConfig.fonts.extendedStylesheetUrl).toBe(
      sharedFontUrl('realm-fonts-extended.0461ba9d448a.css'),
    );
    expect(siteConfig.fonts.firstPaintFontUrl).toBe(
      sharedFontUrl('dosis/dosis-300-normal-002.woff2'),
    );
  });
});
