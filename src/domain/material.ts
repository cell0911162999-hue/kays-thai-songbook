import { cleanChart } from './chart';
import { uuid } from './text';
import type { Chunk, Line, Material, Section, Status, StoredStatus } from './types';

export const MAX_JSON = 10 * 1024 * 1024;
const LIMITS = { sections: 200, lines: 1000, chunks: 60, text: 2000 };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = LIMITS.text): string => (typeof v === 'string' ? v.normalize('NFC').slice(0, max) : '');
const time = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

export class SchemaError extends Error {}

function parseChunk(raw: unknown, i: number, where: string): Chunk {
  if (!isObj(raw)) throw new SchemaError(`${where} 的第 ${i + 1} 個語塊格式不對`);
  const c: Chunk = {
    thai: str(raw.thai), roman: str(raw.roman), zh: str(raw.zh),
    color: Number.isInteger(raw.color) && (raw.color as number) >= 0 && (raw.color as number) <= 4 ? (raw.color as number) : i % 5,
  };
  if (typeof raw.romanLegacy === 'string') c.romanLegacy = str(raw.romanLegacy);
  if (typeof raw.romanNeedsReview === 'boolean') c.romanNeedsReview = raw.romanNeedsReview;
  if (str(raw.note)) c.note = str(raw.note);
  return c;
}

/** 檢查並整理段落。看不懂的結構直接報錯，不猜內容；缺欄位保留空字串。 */
export function parseSections(raw: unknown): Section[] {
  if (!Array.isArray(raw)) throw new SchemaError('找不到 sections 段落清單');
  if (raw.length > LIMITS.sections) throw new SchemaError('段落太多');
  const sectionIds = new Set<string>();
  const lineIds = new Set<string>();
  const unique = (id: string, used: Set<string>) => {
    let x = id;
    for (let n = 2; used.has(x); n++) x = `${id}~${n}`;
    used.add(x);
    return x;
  };
  return raw.map((s, si) => {
    if (!isObj(s)) throw new SchemaError(`第 ${si + 1} 段格式不對`);
    const title = str(s.title, 200) || `段落 ${si + 1}`;
    const id = unique(str(s.id, 200) || `section-${si + 1}`, sectionIds);
    if (s.lines !== undefined && !Array.isArray(s.lines)) throw new SchemaError(`「${title}」的 lines 必須是清單`);
    const rawLines = (s.lines ?? []) as unknown[];
    if (rawLines.length > LIMITS.lines) throw new SchemaError(`「${title}」行數太多`);
    const lines = rawLines.map((l, li): Line => {
      const where = `「${title}」第 ${li + 1} 行`;
      if (!isObj(l)) throw new SchemaError(`${where}格式不對`);
      let start = time(l.start);
      let end = time(l.end);
      if (start !== null && end !== null && end <= start) start = end = null;
      const base = {
        id: unique(str(l.id, 200) || `${id}-line-${li + 1}`, lineIds), start, end,
        ...(str(l.translation) && { translation: str(l.translation) }),
        ...(str(l.note) && { note: str(l.note) }),
        ...(l.needsReview === true && { needsReview: true }),
      };
      if (l.type === 'plain' || (l.type === undefined && typeof l.text === 'string')) return { ...base, type: 'plain', text: str(l.text) };
      if (l.type !== undefined && l.type !== 'chunks') throw new SchemaError(`${where}的 type 只能是 chunks 或 plain`);
      if (!Array.isArray(l.chunks)) throw new SchemaError(`${where}沒有 chunks`);
      if (l.chunks.length > LIMITS.chunks) throw new SchemaError(`${where}語塊太多`);
      return { ...base, type: 'chunks', chunks: l.chunks.map((c, ci) => parseChunk(c, ci, where)) };
    });
    const out: Section = { id, title, lines };
    if (str(s.label)) out.label = str(s.label, 200);
    if (Array.isArray(s.repeatOf)) out.repeatOf = s.repeatOf.map((x) => str(x, 200)).filter(Boolean);
    return out;
  });
}

const STATUSES: StoredStatus[] = ['partial', 'draft', 'reviewed'];

function parseTimes(raw: Record<string, unknown>): NonNullable<Material['otherTimes']> {
  const pair = (v: unknown) => {
    const [start, end] = isObj(v) ? [time(v.start), time(v.end)] : [null, null];
    return start !== null && end !== null && end <= start ? { start: null, end: null } : { start, end };
  };
  return Object.fromEntries(Object.entries(raw).filter(([k, v]) => /^(audio|yt:[\w-]{11})$/.test(k) && isObj(v))
    .map(([k, v]) => [k, Object.fromEntries(Object.entries(v as Record<string, unknown>).slice(0, 5000).map(([id, x]) => [id, pair(x)]))]));
}

/** schema v2 */
export function parseMaterial(raw: unknown, songId?: string): Material {
  if (!isObj(raw)) throw new SchemaError('教材格式不對');
  const sid = songId ?? str(raw.songId, 200);
  if (!sid) throw new SchemaError('教材沒有 songId，無法知道屬於哪首歌');
  return {
    schemaVersion: 2, songId: sid,
    materialId: str(raw.materialId, 200) || `m-${uuid()}`,
    status: STATUSES.includes(raw.status as StoredStatus) ? (raw.status as StoredStatus) : raw.status === 'timed' ? 'reviewed' : 'partial',
    sourceNote: str(raw.sourceNote),
    ...(str(raw.notes) && { notes: str(raw.notes) }),
    ...(typeof raw.lyricsNeedsReview === 'boolean' && { lyricsNeedsReview: raw.lyricsNeedsReview }),
    ...(str(raw.timeSource, 50) && { timeSource: str(raw.timeSource, 50) }),
    ...(isObj(raw.otherTimes) && { otherTimes: parseTimes(raw.otherTimes) }),
    ...(isObj(raw.legacy) && { legacy: raw.legacy }),
    ...(cleanChart(raw.chart) && { chart: cleanChart(raw.chart) }),
    sections: parseSections(raw.sections),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

/** 舊格式（Appendix B 的 songs[]）→ v2。所有原欄位都留在 v2 欄位或 legacy 裡。 */
export function migrateV1(raw: unknown, songId: string): Material {
  if (!isObj(raw)) throw new SchemaError('舊教材格式不對');
  const { sections, notes, lyricsNeedsReview, ...legacy } = raw;
  return {
    schemaVersion: 2, songId, materialId: str(raw.id, 200) || songId, status: 'draft',
    sourceNote: str(raw.lyricsSource),
    ...(str(notes) && { notes: str(notes) }),
    lyricsNeedsReview: typeof lyricsNeedsReview === 'boolean' ? lyricsNeedsReview : true,
    legacy, sections: parseSections(sections), updatedAt: 0,
  };
}

export const allLines = (m: Material | undefined): Line[] => m?.sections.flatMap((s) => s.lines) ?? [];
export const lineText = (l: Line): string => (l.type === 'plain' ? l.text : l.chunks.map((c) => c.thai).join(''));
export const lineZh = (l: Line): string => (l.type === 'plain' ? '' : l.translation || l.chunks.map((c) => c.zh).join(''));

const lineMissing = (l: Line): boolean =>
  l.type === 'plain' ? !l.text.trim() : !l.chunks.length || l.chunks.some((c) => !c.thai.trim() || !c.roman.trim() || !c.zh.trim());
export const missingCount = (m: Material): number => allLines(m).filter(lineMissing).length;
export const hasTime = (l: Line): boolean => l.start !== null && l.end !== null && l.end > l.start;

export function statusOf(m: Material | undefined): Status {
  const lines = allLines(m);
  if (!m || !lines.length) return 'none';
  if (m.status === 'partial' || lines.some(lineMissing)) return 'partial';
  if (m.status === 'reviewed') return lines.every(hasTime) ? 'timed' : 'reviewed';
  return 'draft';
}

export const STATUS_LABEL: Record<Status, string> = {
  none: '待新增', partial: '部分完成', draft: '草稿，待核對', reviewed: '已核對', timed: '已校準時間',
};

const contentKey = (l: Line): string =>
  JSON.stringify(l.type === 'plain' ? ['p', l.text] : ['c', l.chunks.map((c) => [c.thai, c.roman, c.zh])]);

/** 把新段落接到既有教材。重複匯入同一份不會多出行；同 ID 但內容不同會換新 ID。 */
export function appendSections(old: Section[], incoming: Section[]): { sections: Section[]; added: number; skipped: number } {
  const sections = old.map((s) => ({ ...s, lines: [...s.lines] }));
  const byLine = new Map(sections.flatMap((s) => s.lines).map((l) => [l.id, l]));
  let added = 0;
  let skipped = 0;
  for (const inc of incoming) {
    const fresh: Line[] = [];
    for (const l of inc.lines) {
      let id = l.id;
      let dup = false;
      for (let n = 2; byLine.has(id); n++) {
        if (contentKey(byLine.get(id)!) === contentKey(l)) { dup = true; break; }
        id = `${l.id}~${n}`;
      }
      if (dup) { skipped++; continue; }
      const line = { ...l, id };
      byLine.set(id, line);
      fresh.push(line);
      added++;
    }
    const target = sections.find((s) => s.title === inc.title && (s.id === inc.id || s.id.startsWith(`${inc.id}~`))) ?? sections.find((s) => s.title === inc.title && fresh.length > 0);
    if (target) target.lines.push(...fresh);
    else if (fresh.length || !inc.lines.length) {
      let id = inc.id;
      for (let n = 2; sections.some((s) => s.id === id); n++) id = `${inc.id}~${n}`;
      sections.push({ ...inc, id, lines: fresh });
    }
  }
  return { sections, added, skipped };
}

export const stripTimes = (sections: Section[]): Section[] =>
  sections.map((s) => ({ ...s, lines: s.lines.map((l) => ({ ...l, start: null, end: null })) }));

// ── 貼上文字 ────────────────────────────────────────────

const THAI = /[\u0e00-\u0e7f]/;
const HAN = /[\u3400-\u9fff]/;
const HEADER = /^(?:#+\s*(.+)|[[【](.+)[\]】])$/;

/** 一行三語 → 語塊。用 / 切；三語組數不同時留空並標示待處理。 */
export function buildLine(thai: string, roman: string, zh: string): Line {
  const cut = (s: string) => (s.trim() ? s.split('/').map((x) => x.trim()).filter(Boolean) : []);
  const [t, r, z] = [cut(thai), cut(roman), cut(zh)];
  const n = Math.max(t.length, r.length, z.length, 1);
  const mismatch = [t, r, z].some((x) => x.length > 0 && x.length !== n);
  return {
    id: `l-${uuid()}`, type: 'chunks', start: null, end: null,
    ...(mismatch && { needsReview: true, note: '三語的語塊數不一致，空白處待處理' }),
    chunks: Array.from({ length: n }, (_, i) => ({ thai: t[i] ?? '', roman: r[i] ?? '', zh: z[i] ?? '', color: i % 5 })),
  };
}
const plain = (text: string): Line => ({ id: `l-${uuid()}`, type: 'plain', text, start: null, end: null });

/**
 * auto：每行三欄（tab 或 |），或泰文／拼音／中文三行一組。
 * original：每一行都是獨立的原文。
 */
export function parsePasted(text: string, mode: 'auto' | 'original', title: string): Section[] {
  const out: Section[] = [];
  let cur: Section = { id: `s-${uuid()}`, title, lines: [] };
  out.push(cur);
  let group: { thai: string; roman: string; zh: string } | null = null;
  const flush = () => {
    if (group) cur.lines.push(buildLine(group.thai, group.roman, group.zh));
    group = null;
  };
  for (const rawLine of text.normalize('NFC').replace(/\r\n?/g, '\n').split('\n')) {
    const s = rawLine.trim();
    if (!s) { flush(); continue; }
    const h = s.match(HEADER);
    if (h) {
      flush();
      cur = { id: `s-${uuid()}`, title: (h[1] ?? h[2]).trim(), lines: [] };
      out.push(cur);
      continue;
    }
    if (mode === 'original') { cur.lines.push(THAI.test(s) ? buildLine(s, '', '') : plain(s)); continue; }
    const cols = rawLine.split(/\t|\||｜/).map((x) => x.trim());
    if (cols.length >= 2 && cols.some((c) => THAI.test(c))) {
      flush();
      cur.lines.push(buildLine(cols[0], cols[1] ?? '', cols.slice(2).join(' ')));
      continue;
    }
    const g: { thai: string; roman: string; zh: string } | null = group;
    if (THAI.test(s)) { flush(); group = { thai: s, roman: '', zh: '' }; }
    else if (HAN.test(s) && g && !g.zh) g.zh = s;
    else if (!HAN.test(s) && g && !g.roman && !g.zh) g.roman = s;
    else { flush(); cur.lines.push(plain(s)); }
  }
  flush();
  return out.filter((s) => s.lines.length);
}

// ── 編輯 ────────────────────────────────────────────────

/** 在三個欄位裡想切開的地方打 /，再拆成多個語塊。 */
export function splitChunk(chunks: Chunk[], i: number): Chunk[] | null {
  const c = chunks[i];
  const cut = (s: string) => s.split('/').map((x) => x.trim());
  const [t, r, z] = [cut(c.thai), cut(c.roman), cut(c.zh)];
  if (t.length < 2) return null;
  const n = Math.max(t.length, r.length, z.length);
  const parts = Array.from({ length: n }, (_, k): Chunk => ({
    ...(k === 0 ? c : {}), thai: t[k] ?? '', roman: r[k] ?? '', zh: z[k] ?? '', color: (c.color + k) % 5,
  }));
  return [...chunks.slice(0, i), ...parts, ...chunks.slice(i + 1)];
}

export function mergeChunk(chunks: Chunk[], i: number): Chunk[] {
  const [a, b] = [chunks[i], chunks[i + 1]];
  if (!b) return chunks;
  const join = (x: string, y: string, sep = '') => (x && y ? x + sep + y : x || y);
  const m: Chunk = { ...a, thai: join(a.thai, b.thai), roman: join(a.roman, b.roman, ' '), zh: join(a.zh, b.zh) };
  if (a.romanLegacy || b.romanLegacy) m.romanLegacy = join(a.romanLegacy ?? a.roman, b.romanLegacy ?? b.roman, ' ');
  if (a.romanNeedsReview || b.romanNeedsReview) m.romanNeedsReview = true;
  if (a.note || b.note) m.note = join(a.note ?? '', b.note ?? '', '\n');
  return [...chunks.slice(0, i), m, ...chunks.slice(i + 2)];
}

export function move<T>(arr: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** 段落導覽用的短名 */
export function shortTitle(s: Section): string {
  const parts = s.title.replace(/（[^）]*）/g, '').split(' · ').at(-1)!.split('｜').map((x) => x.replace(/^\d+\.\s*/, '').trim());
  const useful = parts.filter((x) => x && !/^第.+段$/.test(x));
  return useful[0] || s.title;
}
export const fullTitle = (s: Section): string => (s.label ? `${s.title}｜${s.label}` : s.title);

export function aiPrompt(song: { title: string; artist: string; id: string }): string {
  return `請將我接下來提供的這首歌曲歌詞文字或截圖，轉成個人泰語學習教材。曲目：${song.title}；歌手：${song.artist}；歌曲 ID：${song.id}。只轉寫我提供的文字，不使用外部音訊或歌詞，不補寫未提供或看不清楚的部分。逐句依語意切分 Chunking，每個語塊包含 thai、roman、zh、color。羅馬拼音使用易讀英文字母，保留 a、à、â、á、ǎ，避免 ɔ、ə、ʉ、ɛ 等特殊音標與中文諧音；偏好 bp、dt、g、uea、oo、or、er，適當使用長母音和連字號。使用臺灣繁體中文。保留段落、現有行順序及重複內容；不確定的地方標示待核對，不猜測時間碼。輸出符合本網站教材 schema 的 JSON，不額外加入其他曲目。若只有原文，仍允許缺欄位／部分完成。

本網站教材 schema 的格式示例（內容是自創例句，不是歌詞）。color 是 0–4；同一句的語塊依序換色。中文或英文歌詞行用 {"type":"plain","text":"..."}。不確定的行加上 "needsReview": true。
${JSON.stringify({
    schemaVersion: 2, songId: song.id, materialId: 'draft', status: 'partial', sourceNote: '使用者提供的文字或截圖',
    sections: [{ id: 'verse-1', title: 'Verse 1｜主歌', lines: [{
      id: 'verse-1-line-1', type: 'chunks', start: null, end: null,
      chunks: [{ thai: 'สวัสดี', roman: 'sà-wàt-dii', zh: '你好', color: 0 }, { thai: 'คุณ', roman: 'kun', zh: '你', color: 1 }],
    }] }],
  }, null, 2)}`;
}
