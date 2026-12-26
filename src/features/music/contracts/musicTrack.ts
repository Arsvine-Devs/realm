import {
  audioCatalogUrl as resolveAudioCatalogUrl,
  parseAudioCatalog,
  type AudioTrack,
} from '@arsvine/sdk/media';
import { coreOrigins, platformConfig } from '@arsvine/sdk/topology';

export const audioCatalogUrl: string = resolveAudioCatalogUrl();

const PLAYLIST_ORDER = [
  'dont-be-so-serious',
  'jane-doe',
  'never-feat-evil-neuro',
  'somniomancer-null-set',
  'vermilion',
  'adelphoclast',
] as const;

export type MusicTrack = AudioTrack;

const ALLOWED_MEDIA_PREFIXES = [`${platformConfig.media.casPrefix}/`, '/media/'] as const;

function isAllowedTrackUrl(rawUrl: string): boolean {
  const parsed = new URL(rawUrl);
  if (parsed.origin !== coreOrigins.cdn) return false;
  return ALLOWED_MEDIA_PREFIXES.some((prefix) => parsed.pathname.startsWith(prefix));
}

export function readRealmPlaylist(raw: unknown): MusicTrack[] {
  const catalog = parseAudioCatalog(raw);
  const tracks = new Map<string, MusicTrack>();

  for (const track of catalog.tracks) {
    if (!isAllowedTrackUrl(track.url) || tracks.has(track.id)) {
      throw new Error('Invalid shared audio track');
    }
    tracks.set(track.id, track);
  }

  return PLAYLIST_ORDER.flatMap((id) => {
    const track = tracks.get(id);
    return track ? [track] : [];
  });
}
