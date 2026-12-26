import { describe, expect, it } from 'vitest';
import { audioCatalogUrl as sdkAudioCatalogUrl, casUrl } from '@arsvine/sdk/media';
import { audioCatalogUrl, readRealmPlaylist } from '@/features/music/contracts/musicTrack';

const casTrack = (id: string, hexChar: string) => ({
  id,
  title: id,
  artist: 'Fixture',
  url: casUrl(hexChar.repeat(64), 'm4a'),
});

const legacyMediaTrack = (id: string) => ({
  id,
  title: id,
  artist: 'Fixture',
  url: new URL(`../realm/audio/${id}.hash.m4a`, audioCatalogUrl).href,
});

describe('shared audio catalog', () => {
  it('delegates audioCatalogUrl to @arsvine/sdk/media', () => {
    expect(audioCatalogUrl).toBe(sdkAudioCatalogUrl());
    expect(audioCatalogUrl).toBe('https://cdn.arsvine.com/media/shared/audio.json');
  });

  it('selects Realm tracks in presentation order across global CAS and shared media URLs', () => {
    const first = casTrack('dont-be-so-serious', 'a');
    const second = legacyMediaTrack('jane-doe');
    expect(
      readRealmPlaylist({
        tracks: [second, casTrack('ripple-demo', 'b'), first],
      }),
    ).toEqual([first, second]);
  });

  it('rejects a track that traverses outside /cas/ or /media/ or leaves cdn.arsvine.com', () => {
    const traversal = {
      ...legacyMediaTrack('jane-doe'),
      url: `${new URL(audioCatalogUrl).origin}/media/../privileged.m4a`,
    };
    expect(() => readRealmPlaylist({ tracks: [traversal] })).toThrow('Invalid shared audio track');

    const foreignOrigin = {
      ...casTrack('jane-doe', 'c'),
      url: `https://evil.example/cas/${'c'.repeat(64)}.m4a`,
    };
    expect(() => readRealmPlaylist({ tracks: [foreignOrigin] })).toThrow(
      'Invalid shared audio track',
    );
  });

  it('delegates schema validation to @arsvine/sdk/media parseAudioCatalog', () => {
    expect(() =>
      readRealmPlaylist({
        tracks: [{ id: '', title: 'x', artist: 'y', url: 'https://cdn.arsvine.com/cas/a.m4a' }],
      }),
    ).toThrow('invalid_catalog');
  });
});
