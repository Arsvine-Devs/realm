import { cdnOrigin } from '@/shared/config/site-endpoints';
import { PUBLIC_MEDIA_PATH } from '@/shared/lib/media';

export const audioCatalogUrl = `${cdnOrigin}${PUBLIC_MEDIA_PATH}/shared/audio.json`;

const PLAYLIST_ORDER = [
  'dont-be-so-serious',
  'jane-doe',
  'never-feat-evil-neuro',
  'somniomancer-null-set',
  'vermilion',
  'adelphoclast',
];

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  url: string;
}

export function readRealmPlaylist(catalog: unknown): MusicTrack[] {
  if (
    !catalog ||
    typeof catalog !== 'object' ||
    !('tracks' in catalog) ||
    !Array.isArray(catalog.tracks)
  ) {
    throw new Error('Invalid shared audio catalog');
  }

  const tracks = new Map<string, MusicTrack>();
  for (const item of catalog.tracks as unknown[]) {
    if (!item || typeof item !== 'object') throw new Error('Invalid shared audio track');
    const { id, title, artist, url } = item as Partial<MusicTrack>;
    const source =
      typeof url === 'string' && url.startsWith(`${cdnOrigin}${PUBLIC_MEDIA_PATH}/`)
        ? new URL(url)
        : null;
    if (
      typeof id !== 'string' ||
      !id ||
      typeof title !== 'string' ||
      typeof artist !== 'string' ||
      !source?.pathname.startsWith(`${PUBLIC_MEDIA_PATH}/`) ||
      tracks.has(id)
    ) {
      throw new Error('Invalid shared audio track');
    }
    tracks.set(id, { id, title, artist, url: source.href });
  }

  return PLAYLIST_ORDER.flatMap((id) => {
    const track = tracks.get(id);
    return track ? [track] : [];
  });
}
