import { isTrackId, trackUrl } from './spotify';
import { matches, normalize, safeUrl, uuid } from './text';
import type { AlternateRelease, ArtistMeta, Track } from './types';

export const LMSY = 'LMSY（Lookmhee & Sonya）';
const LMSY_MEMBERS = ['Lookmhee Punyapat', 'Sonya Saranphat'];
export const MEDLEY_ID = 'custom:whatever-medley';

const str = (v: unknown, max = 500): string => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' ? String(v) : '');

export function splitArtists(s: string): string[] {
  return s.split(/\s*(?:,|、|;|\s&\s|\sfeat\.?\s|\sft\.?\s)\s*/i).map((x) => x.trim()).filter(Boolean);
}

export const isLmsy = (artists: string[]): boolean =>
  LMSY_MEMBERS.every((m) => artists.some((a) => normalize(a) === normalize(m)));

/** 決定預設分類：LMSY 優先，其次沿用同一位主唱既有的分類或別名，否則用第一位演唱者。 */
export function deriveGroup(artists: string[], tracks: Track[], metas: ArtistMeta[]): string {
  if (isLmsy(artists)) return LMSY;
  const first = artists[0]?.trim();
  if (!first) return '歌手待確認';
  const n = normalize(first);
  const meta = metas.find((m) => [m.id, m.displayName, ...m.aliases].some((x) => normalize(x) === n));
  if (meta) return meta.id;
  const same = tracks.find((t) => t.artistGroup !== LMSY &&
    (normalize(t.artistGroup) === n || (t.artists[0] && normalize(t.artists[0]) === n)));
  return same?.artistGroup ?? first;
}

export const groupOf = (t: Track): string => t.user.group || t.artistGroup;

/** 把一筆外部資料（Appendix A、CSV、JSON）轉成 Track；沒有可用 ID 或歌名時回傳原因。 */
export function toTrack(raw: Record<string, unknown>, tracks: Track[], metas: ArtistMeta[], now = Date.now()): { track: Track; missing: string[] } | { error: string } {
  const id = str(raw.spotifyTrackId).trim();
  if (id && !isTrackId(id)) return { error: `Spotify 曲目 ID 格式不對：${id}` };
  const title = str(raw.title).trim();
  if (!id && !title) return { error: '沒有曲目 ID，也沒有歌名' };
  const artists = Array.isArray(raw.artists) ? raw.artists.map((a) => str(a)).filter(Boolean) : splitArtists(str(raw.artist));
  const missing = [!title && '歌名', !artists.length && '歌手', !id && 'Spotify ID'].filter((x): x is string => !!x);
  const alternateReleases = (Array.isArray(raw.alternateReleases) ? raw.alternateReleases : [])
    .filter((a): a is AlternateRelease => !!a && isTrackId((a as AlternateRelease).spotifyTrackId))
    .map((a) => ({ spotifyTrackId: a.spotifyTrackId, album: str(a.album), spotifyUrl: safeUrl(a.spotifyUrl) }));
  return {
    missing,
    track: {
      id: id ? `spotify:${id}` : /^custom:.+/.test(str(raw.id)) ? str(raw.id) : `custom:${uuid()}`,
      source: id ? 'spotify' : 'custom',
      kind: 'song',
      spotifyTrackId: id || undefined,
      title: title || '歌名待確認',
      displayTitle: str(raw.displayTitle) || title || '歌名待確認',
      romanTitle: str(raw.romanTitle),
      artist: str(raw.artist) || artists.join(' & '),
      artists,
      artistGroup: str(raw.artistGroup) || deriveGroup(artists, tracks, metas),
      album: str(raw.album),
      url: id ? trackUrl(id) : safeUrl(raw.spotifyUrl),
      matchStatus: str(raw.matchStatus),
      alternateReleases,
      relatedMaterialId: str(raw.relatedLearningMaterialId) || undefined,
      learningNote: str(raw.learningNote) || undefined,
      playlistOrder: typeof raw.playlistOrder === 'number' ? raw.playlistOrder : undefined,
      pending: !title || !artists.length || undefined,
      addedAt: now,
      user: {},
    },
  };
}

export function seedTracks(catalog: { tracks: Record<string, unknown>[] }, now = Date.now()): Track[] {
  const out: Track[] = [];
  for (const raw of catalog.tracks) {
    const r = toTrack(raw, out, [], now);
    if ('error' in r) throw new Error(r.error);
    out.push(r.track);
  }
  out.push(medleyTrack(now));
  return out;
}

export const medleyTrack = (now = Date.now()): Track => ({
  id: MEDLEY_ID, source: 'custom', kind: 'medley',
  title: 'Whatever 中泰組曲', displayTitle: 'Whatever 中泰組曲', romanTitle: 'Mâi dâi gôr mâi ao',
  artist: 'PiXXiE feat. Zom Marie（泰語原曲）', artists: ['PiXXiE', 'Zom Marie'], artistGroup: 'PiXXiE',
  album: '', url: 'https://www.youtube.com/watch?v=Zpu7kzkEvGE', matchStatus: '',
  alternateReleases: [], learningNote: '自訂的中泰、英文混唱練習版本，和 Spotify 原曲分開。外部連結是泰語原曲。',
  addedAt: now, user: {},
});

/** 有其他發行版本、又還沒確認過的歌 */
export const versionPending = (t: Track): boolean => t.alternateReleases.length > 0 && !t.user.versionConfirmed;
export const officialUrl = (t: Track): string => (t.user.preferredReleaseId ? trackUrl(t.user.preferredReleaseId) : t.url);

export function searchTracks(tracks: Track[], metas: Map<string, ArtistMeta>, q: string): Track[] {
  return tracks.filter((t) => {
    const g = groupOf(t);
    const m = metas.get(g);
    return matches([t.title, t.displayTitle, t.romanTitle, t.user.nickname ?? '', t.artist, ...t.artists, g, m?.displayName ?? '', ...(m?.aliases ?? [])], q);
  });
}

export interface Group { id: string; name: string; songs: Track[]; medleys: Track[] }

export function groupTracks(tracks: Track[], metas: Map<string, ArtistMeta>, sort: 'count' | 'alpha'): Group[] {
  const map = new Map<string, Group>();
  for (const t of tracks) {
    const id = groupOf(t);
    if (!map.has(id)) map.set(id, { id, name: metas.get(id)?.displayName || id, songs: [], medleys: [] });
    const g = map.get(id)!;
    (t.kind === 'medley' ? g.medleys : g.songs).push(t);
  }
  const alpha = (a: Group, b: Group) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  return [...map.values()].sort((a, b) => (sort === 'count' ? b.songs.length - a.songs.length || alpha(a, b) : alpha(a, b)));
}

/** 其他分類裡，這位歌手也有參與的歌 */
export function alsoPerforms(groupId: string, tracks: Track[], metas: Map<string, ArtistMeta>): Track[] {
  const m = metas.get(groupId);
  const names = new Set([groupId, m?.displayName ?? '', ...(m?.aliases ?? [])].map(normalize));
  if (groupId === LMSY) LMSY_MEMBERS.forEach((x) => names.add(normalize(x)));
  else tracks.filter((t) => t.artistGroup === groupId && t.artists[0]).forEach((t) => names.add(normalize(t.artists[0])));
  names.delete('');
  return tracks.filter((t) => groupOf(t) !== groupId && t.artists.some((a) => names.has(normalize(a))));
}
