import { useSyncExternalStore } from 'react';
import catalog from '../../data/catalog.seed.json';
import { groupOf, seedTracks } from '../domain/catalog';
import { mergeTrack, parseImport, type Parsed } from '../domain/io';
import { allLines, appendSections, stripTimes } from '../domain/material';
import { chartsOf } from '../domain/chart';
import { alignTimes, sourceKey } from '../domain/source';
import { uuid } from '../domain/text';
import type {
  ArtistMeta, AudioMeta, Backup, Chunk, Favorite, Material, MaterialVersion, Playlist, Progress, Snapshot, Track, TrackUser,
} from '../domain/types';
import { KEYS, openDb, type Db, type Op, type StoreName } from './db';
import { exportSettings, importSettings } from './settings';

export interface State {
  ready: boolean;
  persistent: boolean;
  error: string | null;
  meta: Record<string, { key: string; value: unknown }>;
  tracks: Record<string, Track>;
  artists: Record<string, ArtistMeta>;
  materials: Record<string, Material>;
  versions: Record<string, MaterialVersion>;
  favorites: Record<string, Favorite>;
  progress: Record<string, Progress>;
  playlists: Record<string, Playlist>;
  snapshots: Record<string, Snapshot>;
  audioMeta: Record<string, AudioMeta>;
}

const empty = (): State => ({
  ready: false, persistent: true, error: null, meta: {}, tracks: {}, artists: {}, materials: {}, versions: {}, favorites: {},
  progress: {}, playlists: {}, snapshots: {}, audioMeta: {},
});
const MEM = ['meta', 'tracks', 'artists', 'materials', 'versions', 'favorites', 'progress', 'playlists', 'snapshots', 'audioMeta'] as const;
const catalogRows = catalog.tracks as unknown as Record<string, unknown>[];
export const CATALOG_NOTE = catalog.notes;

let state = empty();
let db: Db;
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };

export const getState = (): State => state;
export const useLibrary = (): State =>
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getState);

/** 先寫進資料庫，成功後才更新畫面。寫入失敗會往外拋，不會顯示假的「已儲存」。 */
export async function commit(ops: Op[]): Promise<void> {
  if (!ops.length) return;
  await db.write(ops);
  const next: Record<string, Record<string, unknown>> = {};
  for (const o of ops) {
    if (o.s === 'audio') continue;
    const m = (next[o.s] ??= { ...(state[o.s as Exclude<StoreName, 'audio'>] as Record<string, unknown>) });
    if ('put' in o) m[(o.put as Record<string, string>)[KEYS[o.s]]] = o.put;
    else if ('del' in o) delete m[o.del];
    else next[o.s] = {};
  }
  set(next as Partial<State>);
}

export async function loadPrivateSeed(): Promise<string | null> {
  const el = document.getElementById('private-materials');
  if (el?.textContent) return el.textContent;
  try {
    const r = await fetch('./__private/materials.seed.json');
    if (!r.ok || !r.headers.get('content-type')?.includes('json')) return null;
    return await r.text();
  } catch {
    return null;
  }
}

export async function init(open: () => Promise<Db> = openDb, seed: () => Promise<string | null> = loadPrivateSeed): Promise<void> {
  try {
    state = empty();
    db = await open();
    const loaded = await Promise.all(MEM.map(async (s) => [s, Object.fromEntries((await db.all(s)).map((r) => [r[KEYS[s]] as string, r]))] as const));
    set({ ...(Object.fromEntries(loaded) as Partial<State>), persistent: db.persistent });
    if (!state.meta.catalogSeeded) {
      await commit([
        ...seedTracks({ tracks: catalogRows }).map((t): Op => ({ s: 'tracks', put: t })),
        { s: 'meta', put: { key: 'catalogSeeded', value: Date.now() } },
      ]);
    }
    if (!state.meta.materialsSeeded) {
      const text = await seed();
      if (text) {
        const p = parseImport(text, Object.values(state.tracks), Object.values(state.artists), catalogRows);
        await commit([
          ...p.tracks.map((t): Op => ({ s: 'tracks', put: t.track })),
          ...p.materials.filter((m) => !state.materials[m.songId]).map((m): Op => ({ s: 'materials', put: m })),
          { s: 'meta', put: { key: 'materialsSeeded', value: Date.now() } },
        ]);
      }
    }
    set({ ready: true });
  } catch (e) {
    set({ error: e instanceof Error ? e.message : String(e) });
  }
}

export const parseText = (text: string, forSong?: string): Parsed =>
  parseImport(text, Object.values(state.tracks), Object.values(state.artists), catalogRows, forSong);

// ── 曲目與歌手 ───────────────────────────────────────

export const updateUser = (id: string, user: Partial<TrackUser>) =>
  commit([{ s: 'tracks', put: { ...state.tracks[id], user: { ...state.tracks[id].user, ...user } } }]);
export const putTrack = (t: Track) => commit([{ s: 'tracks', put: t }]);

/** 這首歌目前跟唱來源的代號 */
export const keyOf = (id: string): string => sourceKey(state.tracks[id], !!state.audioMeta[id]);

/** 改跟唱來源時，同一批寫入裡把時間碼換成那個錄音的，不同錄音不會混用 */
function sourceOps(id: string, user: Partial<TrackUser>, hasAudio: boolean): Op[] {
  const t = { ...state.tracks[id], user: { ...state.tracks[id].user, ...user } };
  const m = state.materials[id];
  const next = m && alignTimes({ ...m, timeSource: m.timeSource ?? keyOf(id) }, sourceKey(t, hasAudio));
  return [{ s: 'tracks', put: t }, ...(next && next !== m ? [{ s: 'materials', put: next } as Op] : [])];
}
export const setPlaySource = (id: string, playSource: 'youtube' | 'audio') => commit(sourceOps(id, { playSource }, !!state.audioMeta[id]));
export const setYouTube = (id: string, youtubeId: string | undefined) =>
  commit(sourceOps(id, { youtubeId, playSource: youtubeId ? 'youtube' : undefined }, !!state.audioMeta[id]));

export async function deleteTrack(id: string): Promise<void> {
  await commit([
    ...snapshotOps(`刪除「${state.tracks[id].displayTitle}」之前`),
    { s: 'tracks', del: id }, { s: 'materials', del: id }, { s: 'progress', del: id }, { s: 'audio', del: id }, { s: 'audioMeta', del: id },
    ...Object.values(state.favorites).filter((f) => f.songId === id).map((f): Op => ({ s: 'favorites', del: f.id })),
    ...Object.values(state.versions).filter((v) => v.songId === id).map((v): Op => ({ s: 'versions', del: v.id })),
  ]);
}

/** 把 from 的教材、收藏、進度、音訊併到 to（已存在的曲目，或剛補上官方連結的新曲目）。 */
export async function mergeInto(fromId: string, to: Track): Promise<void> {
  const from = state.tracks[fromId];
  const target = state.tracks[to.id] ?? to;
  const ops: Op[] = [
    ...snapshotOps(`合併「${from.displayTitle}」之前`),
    { s: 'tracks', put: { ...target, user: { ...from.user, ...Object.fromEntries(Object.entries(target.user).filter(([, v]) => v)) } } },
    { s: 'tracks', del: fromId },
  ];
  const [a, b] = [state.materials[fromId], state.materials[to.id]];
  if (a) {
    if (b) ops.push(...versionOps(b, '合併前'));
    const key = b ? keyOf(to.id) : keyOf(fromId);
    ops.push({ s: 'materials', put: b ? { ...b, sections: appendSections(b.sections, alignTimes(a, key).sections).sections, updatedAt: Date.now() } : { ...a, timeSource: a.timeSource ?? key, songId: to.id } }, { s: 'materials', del: fromId });
  }
  for (const f of Object.values(state.favorites).filter((x) => x.songId === fromId))
    ops.push({ s: 'favorites', del: f.id }, { s: 'favorites', put: { ...f, songId: to.id, id: favId(to.id, f.thai) } });
  for (const v of Object.values(state.versions).filter((x) => x.songId === fromId)) ops.push({ s: 'versions', put: { ...v, songId: to.id } });
  const p = state.progress[fromId];
  if (p) ops.push({ s: 'progress', del: fromId }, ...(state.progress[to.id] ? [] : [{ s: 'progress', put: { ...p, songId: to.id } } as Op]));
  if (state.audioMeta[fromId] && !state.audioMeta[to.id]) {
    const blob = await db.get('audio', fromId);
    if (blob) ops.push({ s: 'audio', put: { ...blob, songId: to.id } }, { s: 'audioMeta', put: { ...state.audioMeta[fromId], songId: to.id } });
  }
  ops.push({ s: 'audio', del: fromId }, { s: 'audioMeta', del: fromId });
  await commit(ops);
  const merged = state.materials[to.id];
  if (merged && merged.timeSource !== keyOf(to.id)) await commit([{ s: 'materials', put: alignTimes(merged, keyOf(to.id)) }]);
}

export const saveArtist = (a: ArtistMeta) => commit([{ s: 'artists', put: a }]);
/** 移除分類：歌曲留著，改歸到另一個分類 */
export const dissolveGroup = (id: string, to: string) =>
  commit([
    ...Object.values(state.tracks).filter((t) => groupOf(t) === id).map((t): Op => ({ s: 'tracks', put: { ...t, user: { ...t.user, group: to } } })),
    { s: 'artists', del: id },
  ]);

// ── 教材 ─────────────────────────────────────────────

const KEEP_VERSIONS = 10;
function versionOps(m: Material, reason: string): Op[] {
  const old = Object.values(state.versions).filter((v) => v.songId === m.songId).sort((a, b) => b.savedAt - a.savedAt);
  return [
    { s: 'versions', put: { id: uuid(), songId: m.songId, savedAt: Date.now(), reason, material: m } satisfies MaterialVersion },
    ...old.slice(KEEP_VERSIONS - 1).map((v): Op => ({ s: 'versions', del: v.id })),
  ];
}

/** backup 有值時，把目前這份先存成前一版本 */
export async function saveMaterial(m: Material, backup?: string): Promise<void> {
  const old = state.materials[m.songId];
  const next = { ...alignTimes(m, keyOf(m.songId)), updatedAt: Date.now() };
  const lines = new Map(allLines(next).map((l) => [l.id, l]));
  const favs = Object.values(state.favorites).filter((f) => f.songId === m.songId).flatMap((f): Op[] => {
    const l = lines.get(f.lineId);
    const c = l?.type === 'chunks' ? l.chunks.find((x) => x.thai === f.thai) : undefined;
    return c && (c.roman !== f.roman || c.zh !== f.zh || c.note !== f.note) ? [{ s: 'favorites', put: { ...f, roman: c.roman, zh: c.zh, note: c.note } }] : [];
  });
  await commit([...(old && backup ? versionOps(old, backup) : []), { s: 'materials', put: next }, ...favs]);
}
export const deleteMaterial = (songId: string) =>
  commit([...versionOps(state.materials[songId], '刪除教材之前'), { s: 'materials', del: songId }]);

const favId = (songId: string, thai: string) => `${songId}|${thai}`;
export const favOf = (songId: string, thai: string): Favorite | undefined => state.favorites[favId(songId, thai)];
export function toggleFavorite(songId: string, lineId: string, c: Chunk): Promise<void> {
  const id = favId(songId, c.thai);
  if (state.favorites[id]) return commit([{ s: 'favorites', del: id }]);
  const f: Favorite = { id, songId, lineId, thai: c.thai, roman: c.roman, zh: c.zh, color: c.color, note: c.note, addedAt: Date.now() };
  return commit([{ s: 'favorites', put: f }]);
}

export const saveProgress = (songId: string, p: Partial<Progress>, touch = true) =>
  commit([{ s: 'progress', put: { ...state.progress[songId], ...p, songId, at: touch ? Date.now() : (state.progress[songId]?.at ?? Date.now()) } }]);

// ── 音訊 ─────────────────────────────────────────────

export const saveAudio = (songId: string, file: File) =>
  commit([
    { s: 'audio', put: { songId, blob: file } },
    { s: 'audioMeta', put: { songId, name: file.name, type: file.type, size: file.size } satisfies AudioMeta },
    ...sourceOps(songId, { playSource: 'audio' }, true),
  ]);
export const deleteAudio = (songId: string) => commit([
  { s: 'audio', del: songId }, { s: 'audioMeta', del: songId }, ...(state.tracks[songId] ? sourceOps(songId, { playSource: undefined }, false) : []),
]);
export const loadAudio = async (songId: string): Promise<Blob | undefined> => (await db.get('audio', songId))?.blob as Blob | undefined;

// ── 備份、匯入、還原 ─────────────────────────────────

export function makeBackup(): Backup {
  const v = <T,>(r: Record<string, T>) => Object.values(r);
  return {
    app: 'kays-thai-songbook', type: 'backup', schemaVersion: 1, exportedAt: new Date().toISOString(),
    tracks: v(state.tracks), artists: v(state.artists), materials: v(state.materials), favorites: v(state.favorites),
    progress: v(state.progress), playlists: v(state.playlists), settings: exportSettings(),
  };
}

function snapshotOps(reason: string): Op[] {
  const old = Object.values(state.snapshots).sort((a, b) => b.at - a.at);
  return [
    { s: 'snapshots', put: { id: uuid(), at: Date.now(), reason, data: makeBackup() } satisfies Snapshot },
    ...old.slice(4).map((x): Op => ({ s: 'snapshots', del: x.id })),
  ];
}

export async function restoreSnapshot(id: string): Promise<void> {
  const d = state.snapshots[id].data;
  const stores = ['tracks', 'artists', 'materials', 'favorites', 'progress', 'playlists'] as const;
  await commit([
    ...snapshotOps('還原之前'),
    ...stores.flatMap((s): Op[] => [{ s, clear: true }, ...d[s].map((x): Op => ({ s, put: x }))]),
  ]);
  const off = Object.values(state.materials).filter((m) => state.tracks[m.songId] && m.timeSource && m.timeSource !== keyOf(m.songId));
  await commit(off.map((m): Op => ({ s: 'materials', put: alignTimes(m, keyOf(m.songId)) })));
}

export type Conflict = 'keep' | 'append' | 'replace';
export const sameMaterial = (a: Material, b: Material): boolean => JSON.stringify([a.sections, a.status, a.notes, chartsOf(a)]) === JSON.stringify([b.sections, b.status, b.notes, chartsOf(b)]);
export const defaultConflict = (old: Material, inc: Material, kind: Parsed['kind']): Conflict =>
  sameMaterial(old, inc) ? 'keep' : kind === 'backup' ? (inc.updatedAt > old.updatedAt ? 'replace' : 'keep') : 'append';

export function mergeMaterial(old: Material | undefined, inc: Material, how: Conflict): Material | null {
  if (!old) return inc;
  if (how === 'keep') return null;
  if (how === 'replace') return chartsOf(inc).length ? inc : { ...inc, charts: chartsOf(old), chartOn: old.chartOn };
  const r = appendSections(old.sections, inc.sections);
  const adds = !chartsOf(old).length && chartsOf(inc).length > 0;
  const charts = adds ? { charts: chartsOf(inc) } : {};
  if (!r.added) return adds ? { ...old, ...charts } : null;
  const downgrade = old.status === 'reviewed' ? 'draft' : old.status;
  return { ...old, ...charts, sections: r.sections, status: inc.status === 'partial' ? 'partial' : downgrade };
}

export async function applyImport(p: Parsed, choices: Record<string, Conflict>, keepTimes: boolean): Promise<void> {
  const ops: Op[] = snapshotOps('匯入之前');
  const merged = new Map(p.tracks.map((r) => [r.track.id, r.state === 'dup' ? mergeTrack(state.tracks[r.track.id], r.track) : r.track]));
  for (const [, t] of merged) ops.push({ s: 'tracks', put: t });
  const key = (id: string) => sourceKey(merged.get(id) ?? state.tracks[id], !!state.audioMeta[id]);
  // 備份可能替既有歌曲補上 YouTube，沒有匯入教材時也要換成對的時間碼
  for (const [id] of merged) {
    const m = state.materials[id];
    if (m) { const x = alignTimes({ ...m, timeSource: m.timeSource ?? keyOf(id) }, key(id)); if (x !== m) ops.push({ s: 'materials', put: x }); }
  }
  for (const m0 of p.materials) {
    const m = alignTimes(keepTimes ? m0 : { ...m0, otherTimes: undefined, sections: stripTimes(m0.sections) }, key(m0.songId));
    const cur = state.materials[m.songId];
    const old = cur && alignTimes({ ...cur, timeSource: cur.timeSource ?? keyOf(m.songId) }, key(m.songId));
    const next = mergeMaterial(old, m, choices[m.songId] ?? 'append');
    if (!next) continue;
    if (old) ops.push(...versionOps(old, '匯入之前'));
    ops.push({ s: 'materials', put: { ...next, updatedAt: p.kind === 'backup' ? next.updatedAt : Date.now() } });
  }
  const b = p.backup;
  if (b) {
    for (const a of b.artists) if (!state.artists[a.id]) ops.push({ s: 'artists', put: a });
    for (const f of b.favorites) if (!state.favorites[f.id]) ops.push({ s: 'favorites', put: f });
    for (const x of b.playlists) if (!state.playlists[x.id]) ops.push({ s: 'playlists', put: x });
    for (const x of b.progress) if ((state.progress[x.songId]?.at ?? 0) < x.at) ops.push({ s: 'progress', put: x });
  }
  await commit(ops);
  if (b?.settings) importSettings(b.settings);
}
