import { describe, expect, it } from 'vitest';
import { audioCatalogUrl, readRealmPlaylist } from '@/features/music/contracts/musicTrack';

const track = (id: string) => ({
  id,
  title: id,
  artist: 'Fixture',
  url: new URL(`../realm/audio/${id}.hash.m4a`, audioCatalogUrl).href,
});

describe('shared audio catalog', () => {
  it('selects Realm tracks in their presentation order from the shared catalog', () => {
    const first = track('dont-be-so-serious');
    const second = track('jane-doe');
    expect(readRealmPlaylist({ tracks: [second, track('ripple-demo'), first] })).toEqual([
      first,
      second,
    ]);
  });

  it('rejects a track that does not resolve inside the public media path', () => {
    const invalid = {
      ...track('jane-doe'),
      url: `${new URL(audioCatalogUrl).origin}/media/../privileged.m4a`,
    };
    expect(() => readRealmPlaylist({ tracks: [invalid] })).toThrow('Invalid shared audio track');
  });
});
