import type { Line, Material, Track } from './types';

const ID = /^[\w-]{11}$/;
export const isYouTubeId = (s: unknown): s is string => typeof s === 'string' && ID.test(s);
export const youTubeUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`;

/** 從貼上的文字找出 YouTube 影片 ID；歌單或頻道連結不算 */
export function parseYouTube(text: string): string | null {
  for (const raw of text.match(/https?:\/\/[^\s<>"']+/g) ?? []) {
    let u: URL;
    try { u = new URL(raw); } catch { continue; }
    const p = u.pathname.split('/').filter(Boolean);
    const id = u.hostname === 'youtu.be' ? p[0]
      : /^((www|m|music)\.)?youtube(-nocookie)?\.com$/.test(u.hostname) ? (p[0] === 'watch' ? u.searchParams.get('v') : ['shorts', 'embed', 'live'].includes(p[0]) ? p[1] : null) : null;
    if (isYouTubeId(id)) return id;
  }
  return null;
}
export const youTubeSearch = (t: Track): string => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${t.displayTitle} ${t.artist}`)}`;

/** 現在用哪個來源跟唱；兩種都有時看使用者的選擇 */
export function activeSource(t: Track, hasAudio: boolean): 'youtube' | 'audio' | null {
  if (t.user.youtubeId && (t.user.playSource !== 'audio' || !hasAudio)) return 'youtube';
  return hasAudio ? 'audio' : null;
}
/** 時間碼屬於哪個錄音 */
export const sourceKey = (t: Track, hasAudio: boolean): string => (activeSource(t, hasAudio) === 'youtube' ? `yt:${t.user.youtubeId}` : 'audio');

/** 換到另一個錄音：把現在的時間碼收起來，換上那個錄音以前標過的。沒標過就是空白。 */
export function switchTimes(m: Material, from: string, to: string): Material {
  if (from === to) return m.timeSource === to ? m : { ...m, timeSource: to };
  const mapLines = (f: (l: Line) => Line) => m.sections.map((s) => ({ ...s, lines: s.lines.map(f) }));
  const kept = Object.fromEntries(m.sections.flatMap((s) => s.lines).filter((l) => l.start !== null).map((l) => [l.id, { start: l.start, end: l.end }]));
  const { [to]: next = {}, ...rest } = m.otherTimes ?? {};
  const otherTimes = Object.keys(kept).length ? { ...rest, [from]: kept } : rest;
  return {
    ...m, timeSource: to, otherTimes: Object.keys(otherTimes).length ? otherTimes : undefined,
    sections: mapLines((l) => ({ ...l, start: next[l.id]?.start ?? null, end: next[l.id]?.end ?? null })),
  };
}
export const alignTimes = (m: Material, key: string): Material => switchTimes(m, m.timeSource ?? key, key);
