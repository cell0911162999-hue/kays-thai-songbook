import { deriveGroup, medleyTrack, MEDLEY_ID, toTrack } from './catalog';
import { MAX_JSON, migrateV1, parseMaterial, SchemaError } from './material';
import { isYouTubeId } from './source';
import { isTrackId } from './spotify';
import { safeUrl } from './text';
import type { ArtistMeta, Backup, Favorite, LoopMode, Material, Playlist, Progress, Track } from './types';

export interface TrackRow { track: Track; state: 'new' | 'dup'; missing: string[]; hint?: string }
export interface Parsed {
  kind: 'tracks' | 'materials' | 'backup';
  tracks: TrackRow[];
  errors: string[];
  materials: Material[];
  /** 檔案是本站匯出的，時間碼可信；否則預設不採用 */
  trustedTimes: boolean;
  backup?: Backup;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const s = (v: unknown, max = 500): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function parseCsv(text: string): Obj[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  const src = text.replace(/^\ufeff/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"' && !cell) q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  if (!head) return [];
  const keys = head.map((h) => h.trim());
  if (!keys.includes('spotifyTrackId') && !keys.includes('title')) throw new SchemaError('CSV 第一列要有 spotifyTrackId 或 title 欄位');
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

/** AI 的回覆常包在 ``` 裡或前後有說明文字 */
export function extractJson(text: string): unknown {
  const t = text.replace(/^\ufeff/, '').trim();
  const tries = [t, t.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1], t.slice(t.search(/[[{]/), Math.max(t.lastIndexOf('}'), t.lastIndexOf(']')) + 1)];
  for (const x of tries) {
    if (!x) continue;
    try { return JSON.parse(x); } catch { /* 試下一種 */ }
  }
  throw new SchemaError('這不是完整的 JSON。請確認整段內容都有複製到，開頭是 {，結尾是 }。');
}

function songIdForV1(raw: Obj, tracks: Track[], catalog: Obj[]): string {
  const id = s(raw.id, 200);
  if (id === 'whatever-medley') return MEDLEY_ID;
  const c = catalog.find((x) => x.learningMaterialId === id);
  if (c && isTrackId(c.spotifyTrackId)) return `spotify:${c.spotifyTrackId}`;
  return tracks.find((t) => t.id === id)?.id ?? `custom:${id}`;
}

export function parseImport(text: string, tracks: Track[], metas: ArtistMeta[], catalog: Obj[], forSong?: string): Parsed {
  if (text.length > MAX_JSON) throw new SchemaError('檔案超過 10 MB，不匯入');
  if (!text.trim()) throw new SchemaError('還沒有內容');
  const looksJson = /^[\s\ufeff]*(?:[[{]|```)/.test(text) || /"(sections|songs|tracks)"/.test(text);
  if (!looksJson && forSong) throw new SchemaError('這裡要貼教材 JSON。若是歌詞文字，請用「貼上文字」。');
  const data = looksJson ? extractJson(text) : parseCsv(text);
  const out: Parsed = { kind: 'materials', tracks: [], errors: [], materials: [], trustedTimes: false };

  if (isObj(data) && data.app === 'kays-thai-songbook' && data.type === 'backup') {
    const b = parseBackup(data);
    return { ...out, kind: 'backup', backup: b, materials: b.materials, trustedTimes: true, tracks: rows(b.tracks.map((t) => ({ track: t, missing: [] })), tracks) };
  }
  if (isObj(data) && Array.isArray(data.songs)) {
    for (const raw of data.songs as Obj[]) {
      const sid = forSong ?? songIdForV1(raw, tracks, catalog);
      out.materials.push(migrateV1(raw, sid));
      if (!tracks.some((t) => t.id === sid)) {
        const track = sid === MEDLEY_ID ? medleyTrack() : customFromV1(raw, sid, tracks, metas);
        out.tracks.push({ track, state: 'new', missing: [] });
      }
    }
    return single(out, forSong);
  }
  const mats = isObj(data) && Array.isArray(data.materials) ? data.materials
    : isObj(data) && data.sections ? [data]
      : Array.isArray(data) && data.some((x) => isObj(x) && x.sections) ? data : null;
  if (mats) {
    out.trustedTimes = isObj(data) && data.app === 'kays-thai-songbook';
    out.materials = mats.map((m) => parseMaterial(m, forSong));
    for (const m of out.materials)
      if (!tracks.some((t) => t.id === m.songId)) out.errors.push(`歌庫裡沒有 ${m.songId}，這份教材不會匯入。請先新增歌曲，或到該歌曲頁匯入。`);
    out.materials = out.materials.filter((m) => tracks.some((t) => t.id === m.songId));
    return single(out, forSong);
  }
  if (forSong) throw new SchemaError('JSON 裡沒有 sections，這不是一份教材');
  const list = Array.isArray(data) ? data : isObj(data) && Array.isArray(data.tracks) ? data.tracks : null;
  if (!list) throw new SchemaError('看不出這是歌曲、教材還是備份。歌曲要有 tracks，教材要有 sections。');
  out.kind = 'tracks';
  const good: { track: Track; missing: string[] }[] = [];
  list.forEach((raw, i) => {
    if (!isObj(raw)) { out.errors.push(`第 ${i + 1} 筆格式不對`); return; }
    const r = toTrack(raw, [...tracks, ...good.map((g) => g.track)], metas);
    if ('error' in r) out.errors.push(`第 ${i + 1} 筆：${r.error}`);
    else if (good.some((g) => g.track.id === r.track.id)) out.errors.push(`第 ${i + 1} 筆和前面重複，略過`);
    else good.push(r);
  });
  out.tracks = rows(good, tracks);
  return out;
}

function single(p: Parsed, forSong?: string): Parsed {
  if (forSong && p.materials.length > 1) throw new SchemaError('這份 JSON 有好幾首歌的教材，請從「設定」的匯入功能處理。');
  return p;
}

function rows(list: { track: Track; missing: string[] }[], tracks: Track[]): TrackRow[] {
  return list.map(({ track, missing }) => ({
    track, missing, state: tracks.some((t) => t.id === track.id) ? 'dup' : 'new', hint: alternateHint(track.spotifyTrackId, tracks),
  }));
}

export function alternateHint(id: string | undefined, tracks: Track[]): string | undefined {
  const t = id && tracks.find((x) => x.alternateReleases.some((a) => a.spotifyTrackId === id));
  return t ? `這是「${t.displayTitle}」的另一個發行版本` : undefined;
}

function customFromV1(raw: Obj, id: string, tracks: Track[], metas: ArtistMeta[]): Track {
  const artist = s(raw.artist);
  return {
    id, source: 'custom', kind: 'song', title: s(raw.title) || '未命名', displayTitle: s(raw.title) || '未命名', romanTitle: s(raw.romanTitle),
    artist, artists: artist ? [artist] : [], artistGroup: deriveGroup(artist ? [artist] : [], tracks, metas), album: '',
    url: safeUrl(raw.sourceUrl), matchStatus: '', alternateReleases: [], pending: !artist || undefined, addedAt: Date.now(), user: {},
  };
}

/** 外部資料合併進既有曲目：更新官方 metadata，使用者自己的欄位不動，只補空白。 */
export function mergeTrack(old: Track, inc: Track): Track {
  const pick = <K extends keyof Track>(k: K): Track[K] => {
    const v = inc[k];
    return v === '' || v === undefined || (Array.isArray(v) && !v.length) || (k !== 'user' && inc.pending && !old.pending) ? old[k] : v;
  };
  const m: Track = {
    ...old, title: pick('title'), displayTitle: pick('displayTitle'), romanTitle: pick('romanTitle'), artist: pick('artist'), artists: pick('artists'),
    album: pick('album'), matchStatus: pick('matchStatus'), alternateReleases: pick('alternateReleases'), relatedMaterialId: pick('relatedMaterialId'),
    learningNote: pick('learningNote'), playlistOrder: pick('playlistOrder'), artistGroup: old.pending ? pick('artistGroup') : old.artistGroup,
    user: { ...inc.user, ...Object.fromEntries(Object.entries(old.user).filter(([, v]) => v !== undefined && v !== '')) },
  };
  m.pending = !m.artists.length || m.title === '歌名待確認' || undefined;
  return m;
}

const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

export function parseBackup(d: Obj): Backup {
  if (d.schemaVersion !== 1) throw new SchemaError(`備份版本 ${String(d.schemaVersion)} 無法讀取，這個網站支援版本 1`);
  if (!Array.isArray(d.tracks) || !Array.isArray(d.materials)) throw new SchemaError('備份檔缺少歌曲或教材資料');
  const tracks = list(d.tracks).map((raw): Track => {
    const id = s(raw.id, 200);
    if (!/^(spotify|custom):.+/.test(id)) throw new SchemaError(`備份裡的歌曲 ID 不對：${id || '空白'}`);
    const u = isObj(raw.user) ? raw.user : {};
    const r = toTrack({ ...raw, spotifyTrackId: id.startsWith('spotify:') ? id.slice(8) : '', title: s(raw.title) || '歌名待確認' }, [], [], num(raw.addedAt));
    if ('error' in r) throw new SchemaError(r.error);
    return {
      ...r.track, id, kind: raw.kind === 'medley' ? 'medley' : 'song', url: safeUrl(raw.url), artistGroup: s(raw.artistGroup) || '歌手待確認',
      relatedMaterialId: s(raw.relatedMaterialId) || undefined, pending: raw.pending === true || undefined,
      user: {
        nickname: s(u.nickname) || undefined, note: s(u.note, 5000) || undefined, group: s(u.group) || undefined,
        favorite: u.favorite === true || undefined, later: u.later === true || undefined, versionConfirmed: u.versionConfirmed === true || undefined,
        preferredReleaseId: isTrackId(u.preferredReleaseId) ? u.preferredReleaseId : undefined,
        youtubeId: isYouTubeId(u.youtubeId) ? u.youtubeId : undefined,
        playSource: u.playSource === 'audio' || u.playSource === 'youtube' ? u.playSource : undefined,
      },
    };
  });
  const ids = new Set(tracks.map((t) => t.id));
  const modes: LoopMode[] = ['off', 'song', 'line', 'section', 'ab'];
  return {
    app: 'kays-thai-songbook', type: 'backup', schemaVersion: 1, exportedAt: s(d.exportedAt), tracks,
    artists: list(d.artists).filter((a) => s(a.id)).map((a) => ({
      id: s(a.id), displayName: s(a.displayName) || s(a.id), aliases: Array.isArray(a.aliases) ? a.aliases.map((x) => s(x)).filter(Boolean) : [],
    })),
    materials: (d.materials as unknown[]).map((m) => parseMaterial(m)).filter((m) => ids.has(m.songId)),
    favorites: list(d.favorites).filter((f) => s(f.id, 5000) && s(f.songId)).map((f): Favorite => ({
      id: s(f.id, 5000), songId: s(f.songId), lineId: s(f.lineId), thai: s(f.thai, 2000), roman: s(f.roman, 2000), zh: s(f.zh, 2000),
      color: Math.min(4, Math.max(0, Math.trunc(num(f.color) ?? 0))), note: s(f.note, 2000) || undefined, addedAt: num(f.addedAt) ?? 0,
    })),
    progress: list(d.progress).filter((p) => ids.has(s(p.songId))).map((p): Progress => {
      const l = isObj(p.loop) ? p.loop : null;
      return {
        songId: s(p.songId), at: num(p.at) ?? 0, lineId: s(p.lineId) || undefined, audioPos: num(p.audioPos), source: s(p.source, 50) || undefined,
        rate: [0.5, 0.7, 0.75, 0.85, 1].includes(p.rate as number) ? (p.rate as number) : undefined,
        loop: l && modes.includes(l.mode as LoopMode) ? { mode: l.mode as LoopMode, a: num(l.a) ?? null, b: num(l.b) ?? null, targetId: s(l.targetId) || undefined } : undefined,
      };
    }),
    playlists: list(d.playlists).filter((p) => safeUrl(p.url)).map((p): Playlist => ({ id: s(p.id) || safeUrl(p.url), name: s(p.name) || '未命名歌單', url: safeUrl(p.url) })),
    settings: isObj(d.settings) ? d.settings : undefined,
  };
}

export const exportMaterial = (m: Material, t: Track): Obj => ({ app: 'kays-thai-songbook', type: 'material', title: t.title, artist: t.artist, ...m });
