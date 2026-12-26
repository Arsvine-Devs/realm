import { describe, expect, it } from 'vitest';
import { casUrl, fontsCatalogUrl, sharedFontUrl } from '@arsvine/sdk/media';
import {
  avatar,
  buildManagedAssetUrl,
  cover,
  gallery,
  isManagedMediaKey,
  post,
  resolveRawAssetUrl,
} from '@/shared/lib/media';

describe('media helpers', () => {
  it('allows only realm and shared namespaces', () => {
    expect(isManagedMediaKey('realm/images/post/2026/07/08/demo.hash.png')).toBe(true);
    expect(isManagedMediaKey('/shared/fonts/google-fonts.css')).toBe(true);
    expect(isManagedMediaKey('mayrain/images/post/demo.png')).toBe(false);
  });

  it('builds canonical CDN media URLs and protects the namespace', () => {
    expect(buildManagedAssetUrl('realm/images/example picture.png')).toBe(
      'https://cdn.arsvine.com/media/realm/images/example%20picture.png',
    );
    expect(buildManagedAssetUrl('realm/images/example picture.png', '/media')).toBe(
      '/media/realm/images/example%20picture.png',
    );
    expect(() => buildManagedAssetUrl('realm/../../api')).toThrow();
  });

  it('passes through immutable CAS URLs and resolves shared SDK media helpers', () => {
    const immutable = casUrl('b'.repeat(64), 'webp');
    expect(resolveRawAssetUrl({ url: immutable, alt: 'demo' })).toBe(immutable);
    expect(resolveRawAssetUrl(immutable)).toBe(immutable);
    expect(
      resolveRawAssetUrl({
        objectKey: 'realm/images/works/demo.a1b2c3d4.webp',
        url: immutable,
        alt: 'catalog record with both objectKey and CAS url',
      }),
    ).toBe(immutable);
    expect(resolveRawAssetUrl({ objectKey: 'realm/images/works/demo.a1b2c3d4.webp' })).toBe(
      'https://cdn.arsvine.com/media/realm/images/works/demo.a1b2c3d4.webp',
    );
    expect(sharedFontUrl('dosis/dosis-300-normal-002.woff2')).toBe(
      'https://cdn.arsvine.com/media/shared/fonts/dosis/dosis-300-normal-002.woff2',
    );
    expect(fontsCatalogUrl()).toBe('https://cdn.arsvine.com/media/shared/fonts.json');
  });

  it('keeps static-data helpers as stable catalog identities', () => {
    expect(cover('arsvine-realm-preview.webp')).toEqual({
      catalogKey: 'covers/arsvine-realm-preview.webp',
    });
    expect(gallery('photo-ujs-5.webp')).toEqual({ catalogKey: 'gallery/photo-ujs-5.webp' });
    expect(post('arsvine-realm-screenshot-1.png')).toEqual({
      catalogKey: 'posts/arsvine-realm-screenshot-1.png',
    });
    expect(post('arsvine-realm-screenshot-2.png')).toEqual({
      catalogKey: 'posts/arsvine-realm-screenshot-2.png',
    });
    expect(post('endfield-planner-screenshot-1.png')).toEqual({
      catalogKey: 'posts/endfield-planner-screenshot-1.png',
    });
    expect(avatar('avatar-arning-1.webp')).toEqual({ catalogKey: 'avatar/avatar-arning-1.webp' });
  });
});
