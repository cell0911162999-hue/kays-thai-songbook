import { allLines, buildLine, fullTitle, lineText } from './material';
import { uuid } from './text';
import type { Chart, ChartRow, ChartSection, ChordAt, Line, Material, Section } from './types';

const ROOT = '[A-G](?:#|b)?';
const CHORD = new RegExp(`^${ROOT}(?:maj|min|dim|aug|sus|add|M|m|\\+|-|°|ø|Δ|\\d|\\((?:[#b]?\\d+,?|add|sus|maj|no)+\\)|[#b]\\d)*(?:/\\d+)?(?:/${ROOT})?$`);
const tidy = (s: string) => s.replace(/♯/g, '#').replace(/♭/g, 'b');
export const isChord = (s: string): boolean => s.length <= 16 && CHORD.test(tidy(s));

/** 譜上還沒有和弦的地方，不算和弦也不移調 */
export const TODO = '?';
export const chartsOf = (m: Material | undefined): Chart[] => m?.charts ?? (m?.chart ? [m.chart] : []);
export const chartOf = (m: Material | undefined): Chart | undefined => chartsOf(m)[m?.chartOn ?? 0] ?? chartsOf(m)[0];

// ── 移調 ────────────────────────────────────────────────

const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);
const pitch = (r: string) => ('C D EF G A B'.indexOf(r[0]) + (r[1] === '#' ? 1 : r[1] === 'b' ? -1 : 0) + 12) % 12;
const keyName = (c: string) => c.match(/^[A-G][#b]?(?:m(?!aj))?/)?.[0] ?? '';

/** 回傳把一個和弦升降 n 個半音的函式；用升記號或降記號看移調後的調 */
export function shifter(chart: Pick<Chart, 'key' | 'shift' | 'sections'>): (chord: string) => string {
  const n = (((chart.shift ?? 0) % 12) + 12) % 12;
  if (!n) return (c) => c;
  const from = keyName(tidy(chart.key ?? '') || chordsIn(chart)[0] || 'C');
  const root = (pitch(from) + n) % 12;
  const minor = from.endsWith('m') ? 'm' : '';
  const names = FLAT_KEYS.has(FLAT[root] + minor) ? FLAT : SHARP;
  const re = new RegExp(`(^|/)(${ROOT})`, 'g');
  return (c) => c.replace(re, (_, a: string, r: string) => a + names[(pitch(r) + n) % 12]);
}

/** (G D) x2 的外層括號不算和弦，Am7(b5) 的括號要留著 */
export function bare(x: string): [string, string, string] {
  const pre = x.match(/^\(+/)?.[0] ?? '';
  let core = x.slice(pre.length);
  let post = '';
  while (core.endsWith(')') && core.split(')').length > core.split('(').length) { core = core.slice(0, -1); post += ')'; }
  return [pre, core, post];
}
const barTokens = (s: string) => s.split(/[\s|:]+/).map((x) => bare(x)[1]).filter(Boolean);
export const shiftBars = (text: string, f: (c: string) => string): string =>
  text.replace(/[^\s|:]+/g, (x) => { const [a, c, z] = bare(x); return isChord(c) ? a + f(c) + z : x; });

/** 用到的和弦，照出現順序 */
export function chordsIn(chart: Pick<Chart, 'sections'>): string[] {
  return [...new Set(chart.sections.flatMap((s) => s.rows).flatMap((r) => (r.kind === 'bars' ? barTokens(r.text).filter(isChord) : r.kind === 'tab' || r.kind === 'note' ? [] : r.chords.map((c) => c.chord).filter((c) => c !== TODO))))];
}

// ── 把和弦放在字上 ──────────────────────────────────────

/** 不能拆開的地方往前退：上下標母音和聲調、ำ、以及寫在子音前面的母音 */
export function snap(text: string, at: number): number {
  let i = Math.max(0, Math.min(at, text.length));
  while (i > 0 && i < text.length && (/[\p{M}ำะาๅ]/u.test(text[i]) || /[เแโใไ]/.test(text[i - 1]))) i--;
  return i;
}

export interface Piece { chords: string[]; text: string }
/** 一段文字依和弦位置切開；from 是這段文字在整句裡的起點 */
export function pieces(text: string, chords: ChordAt[], from = 0, last = true): Piece[] {
  const end = from + text.length;
  const here = chords.filter((c) => c.at >= from && (c.at < end || (last && c.at >= end)));
  const out: Piece[] = [{ chords: [], text: '' }];
  let pos = 0;
  for (const c of [...here].sort((a, b) => a.at - b.at)) {
    const at = snap(text, c.at - from);
    if (at > pos) { out.at(-1)!.text = text.slice(pos, at); out.push({ chords: [], text: '' }); pos = at; }
    out.at(-1)!.chords.push(c.chord);
  }
  out.at(-1)!.text = text.slice(pos);
  return out.filter((p) => p.text || p.chords.length);
}

// ── 讀譜 ────────────────────────────────────────────────

const NAMES = 'intro|verse|pre-?\\s?chorus|chorus|hook|bridge|solo|instrumental|instru|interlude|refrain|outro|ending|coda|前奏|主歌|前副歌|導歌|副歌|間奏|橋段|獨奏|尾奏|尾段|結尾';
const BARE = new RegExp(`^((?:final |last )?(?:${NAMES})\\s*\\d*[A-Z]?(?:\\s*[x×]\\s*\\d+)?)\\s*(?:[:：]\\s*(.*))?$`, 'i');
const META: [RegExp, 'key' | 'capo' | 'tempo' | 'time' | 'shift'][] = [
  [/^(?:key|調|原調)\s*[:：=]\s*(.+)$/i, 'key'], [/^capo\s*[:：=]?\s*(\d+).*$/i, 'capo'], [/^(?:tempo|bpm|速度)\s*[:：=]?\s*(\d+).*$/i, 'tempo'],
  [/^(?:time|拍號)\s*[:：=]\s*(\d+\/\d+)$/i, 'time'], [/^移調\s*[:：=]\s*([-+]?\d+)$/, 'shift'],
];
const TAB = /^\s*[A-Ga-g]?[#b]?\s*[|:]?[-0-9hpbrsvtxX/\\~()<>|*.=\s]*$/;
const isTab = (s: string) => TAB.test(s) && /--/.test(s) && /[|:]/.test(s);
const FILL = /^(?:[-–%.*/~]+|N\.?C\.?|[x×]\s?\d+|\d+[x×])$/i;
function isBars(s: string): boolean {
  const t = barTokens(s.replace(/\[([^\]]+)\]/g, ' $1 '));
  return t.some(isChord) && t.every((x) => isChord(x) || FILL.test(x));
}
const thaiWidth = (ch: string) => (/\p{M}/u.test(ch) && ch !== 'ำ' ? 0 : /[\u2e80-\u9fff\uff00-\uff60]/.test(ch) ? 2 : 1);

function inline(s: string): { text: string; chords: ChordAt[] } {
  const chords: ChordAt[] = [];
  let text = '';
  let pos = 0;
  for (const m of s.matchAll(/\[([^\]\s]+)\]/g)) {
    if (!isChord(m[1]) && m[1] !== TODO) continue;
    text += s.slice(pos, m.index);
    chords.push({ at: text.length, chord: tidy(m[1]) });
    pos = m.index + m[0].length;
  }
  return { text: text + s.slice(pos), chords };
}
/** 和弦寫在歌詞上一行時，用欄位位置對到字；泰文上下標不佔寬度 */
function above(chordLine: string, lyric: string): ChordAt[] {
  const cols: number[] = [];
  let w = 0;
  [...lyric].forEach((ch) => { for (let k = 0; k < ch.length; k++) cols.push(w); w += thaiWidth(ch); });
  return [...chordLine.matchAll(/\S+/g)].filter((m) => isChord(m[0])).map((m) => {
    const i = cols.findIndex((c, k) => c >= m.index && thaiWidth(lyric[k]) > 0);
    return { at: i < 0 ? lyric.length : i, chord: tidy(m[0]) };
  });
}

type Raw = { kind: 'bars' | 'note'; text: string } | { kind: 'tab'; lines: string[] } | { kind: 'lyric'; text: string; chords: ChordAt[] };
type Meta = Pick<Chart, 'shapes' | 'key' | 'capo' | 'tempo' | 'time' | 'shift'>;

function scan(src: string): { meta: Meta; sections: { title: string; rows: Raw[] }[] } {
  const meta: Meta = {};
  const sections: { title: string; rows: Raw[] }[] = [{ title: '', rows: [] }];
  const header = (title: string) => sections.push({ title: title.trim().slice(0, 200), rows: [] });
  const rows = () => sections.at(-1)!.rows;
  const setMeta = (s: string) => META.some(([re, k]) => {
    const v = s.match(re)?.[1].trim();
    if (!v) return false;
    if (k === 'key' || k === 'time') meta[k] = tidy(v).slice(0, 20);
    else if (Number.isFinite(+v)) meta[k] = Math.max(-11, Math.min(400, +v));
    return true;
  });
  const put = (s: string) => rows().push({ kind: 'bars', text: tidy(s.replace(/\[([^\]]+)\]/g, ' $1 ').trim()) });
  const list = src.slice(0, 200_000).normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  let tabOpen = false;
  for (let i = 0; i < list.length; i++) {
    const line = list[i].replace(/\s+$/, '');
    const s = line.trim();
    const wasTab = tabOpen;
    tabOpen = false;
    if (!s) continue;
    const d = s.match(/^\{\s*([^:}]+?)\s*(?::\s*([^}]*))?\}$/);
    if (d) {
      const [k, v] = [d[1].toLowerCase(), d[2]?.trim() ?? ''];
      const start = k.match(/^(?:start_of_|so)(\w+)$/);
      if (start) header(v || ({ c: 'Chorus', v: 'Verse', b: 'Bridge', t: 'Tab' }[start[1]] ?? start[1].replace(/^./, (x) => x.toUpperCase())));
      else if (/^(c|comment|ci|cb)$/.test(k) && v) header(v);
      else setMeta(`${k}: ${v}`);
      continue;
    }
    if (setMeta(s)) continue;
    const shape = s.match(/^(\S+?)\s*[:=]\s*([xX\d]{6})$/);
    if (shape && isChord(shape[1])) { (meta.shapes ??= {})[tidy(shape[1])] = shape[2].toLowerCase(); continue; }
    if (s.startsWith('>')) { rows().push({ kind: 'note', text: s.slice(1).trim() }); continue; }
    const h = s.match(/^#+\s*(.+)$/) ?? s.match(/^【(.+)】$/) ?? (s.match(/^\[([^\]]+)\]$/) && !isChord(s.slice(1, -1)) ? [s, s.slice(1, -1)] : null);
    if (h) { header(h[1]); continue; }
    const bare = s.match(BARE);
    if (bare && (!bare[2] || isBars(bare[2]))) { header(bare[1]); if (bare[2]) put(bare[2]); continue; }
    if (isTab(line)) {
      const prev = rows().at(-1);
      if (wasTab && prev?.kind === 'tab') prev.lines.push(line); else rows().push({ kind: 'tab', lines: [line] });
      tabOpen = true;
      continue;
    }
    if (isBars(s)) {
      const next = list[i + 1] ?? '';
      const n = next.trim();
      const lyric = n && !s.includes('|') && !s.includes('[') && !isBars(n) && !isTab(next) && !/^[#【{[>]/.test(n) && !BARE.test(n) && !inline(n).chords.length;
      if (!lyric) { put(s); continue; }
      const lead = next.length - next.trimStart().length;
      rows().push({ kind: 'lyric', text: n, chords: above(line, next).map((c) => ({ ...c, at: Math.max(0, Math.min(n.length, c.at - lead)) })) });
      i++;
      continue;
    }
    rows().push({ kind: 'lyric', ...inline(s) });
  }
  return { meta, sections };
}

// ── 和教材的歌詞對上 ────────────────────────────────────

const SKIP = /[^\p{L}\p{M}\p{N}]/u;
function norm(text: string): { s: string; pos: number[] } {
  let s = '';
  const pos: number[] = [];
  for (let i = 0; i < text.length; i++) if (!SKIP.test(text[i])) { s += text[i].toLowerCase()[0]; pos.push(i); }
  return { s, pos };
}
/** 最長共同子序列：回傳相似度與 a 的每個字對到 b 的哪個字 */
function lcs(a: string, b: string): { score: number; map: number[] } {
  const w = b.length + 1;
  const t = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const map: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length) {
    if (j < b.length && a[i] === b[j]) { map.push(j); i++; j++; }
    else if (j < b.length && t[i * w + j + 1] > t[(i + 1) * w + j]) j++;
    else { map.push(j); i++; }
  }
  map.push(b.length);
  return { score: a.length + b.length ? (2 * t[0]) / (a.length + b.length) : 0, map };
}

/** 用 === 名稱 === 分開的幾份譜，一次讀完 */
export function parseCharts(src: string, material?: Material): ChartResult[] {
  const parts: { name?: string; text: string }[] = [{ text: '' }];
  for (const line of src.split(/\r?\n/)) {
    const h = line.trim().match(/^={2,}\s*(.+?)\s*={2,}$/);
    if (h) parts.push({ name: h[1].slice(0, 40), text: '' }); else parts.at(-1)!.text += `${line}\n`;
  }
  const used = parts.slice(0, 13).filter((p) => p.name || p.text.trim());
  return (used.length ? used : parts).map((p) => { const r = parseChart(p.text, material); return p.name ? { ...r, chart: { name: p.name, ...r.chart } } : r; });
}

export interface ChartResult { chart: Chart; matched: number; unmatched: string[]; uncovered: Line[]; chords: string[] }

/** 讀懂和弦譜文字，並把每句歌詞對到教材裡的行。對不上的照原文留著，不丟掉也不猜。 */
export function parseChart(src: string, material?: Material): ChartResult {
  const { meta, sections: raw } = scan(src);
  const lines = allLines(material);
  const texts = lines.map(lineText);
  const normed = texts.map((t) => norm(t).s);
  const used = new Set<number>();
  const unmatched: string[] = [];
  let cursor = 0;
  let matched = 0;

  const place = (text: string, chords: ChordAt[], rows: ChartRow[]) => {
    const n = norm(text);
    const before = chords.map((c) => { const k = n.pos.findIndex((p) => p >= c.at); return k < 0 ? n.s.length : k; });
    let best: { score: number; from: number; size: number; map: number[]; rank: number } | null = null;
    for (let from = 0; from < lines.length && n.s; from++) {
      for (let size = 1, s = ''; size <= 3 && from + size <= lines.length; size++) {
        s += normed[from + size - 1];
        if (s.length > n.s.length * 1.5 || (size > 1 && !normed[from + size - 1])) break;
        if (s.length < n.s.length * 0.66) continue;
        const r = s === n.s ? { score: 1, map: Array.from({ length: s.length + 1 }, (_, i) => i) } : lcs(n.s, s);
        const rank = (used.has(from) ? 2000 : 0) + (from < cursor ? 1000 : 0) + Math.abs(from - cursor);
        if (r.score >= 0.8 && (!best || r.score > best.score + 0.02 || (r.score > best.score - 0.02 && rank < best.rank))) best = { ...r, from, size, rank };
      }
    }
    if (!best && n.s.length >= 3) {
      // 譜上的一行只是教材某一行的一部分
      const order = [...lines.keys()].sort((a, b) => Number(a < cursor - 1) - Number(b < cursor - 1));
      const i = order.find((k) => normed[k].includes(n.s));
      if (i !== undefined) { const off = normed[i].indexOf(n.s); best = { score: 1, from: i, size: 1, rank: 0, map: Array.from({ length: n.s.length + 1 }, (_, k) => k + off) }; }
    }
    if (!best) {
      if (lines.length) unmatched.push(text);
      rows.push({ kind: 'text', text, chords: chords.map((c) => ({ ...c, at: snap(text, c.at) })) });
      return;
    }
    matched++;
    let base = 0;
    for (let k = best.from; k < best.from + best.size; k++) {
      const m = norm(texts[k]);
      const end = base + m.s.length;
      const lastOne = k === best.from + best.size - 1;
      const mine = chords.flatMap((c, ci): ChordAt[] => {
        const at = best!.map[before[ci]];
        if (at < base || (at >= end && !lastOne)) return [];
        return [{ chord: c.chord, at: at >= end ? texts[k].length : snap(texts[k], m.pos[at - base]) }];
      });
      const prev = rows.at(-1);
      if (prev?.kind === 'line' && prev.lineId === lines[k].id && n.s.length < m.s.length) prev.chords = [...prev.chords, ...mine];
      else rows.push({ kind: 'line', lineId: lines[k].id, text: texts[k], chords: mine });
      used.add(k);
      base = end;
    }
    cursor = best.from + best.size;
  };

  const sections = raw.map((s): ChartSection => {
    const rows: ChartRow[] = [];
    for (const r of s.rows) if (r.kind === 'lyric') place(r.text, r.chords, rows); else rows.push(r);
    return { id: '', title: s.title || (rows.every((r) => r.kind !== 'line' && r.kind !== 'text') ? 'Intro' : '歌詞'), rows };
  }).filter((s) => s.rows.length).map((s, i) => ({ ...s, id: `c-${i}` }));
  const chart: Chart = { ...meta, sections };
  return { chart, matched, unmatched, uncovered: lines.filter((_, i) => !used.has(i)), chords: chordsIn(chart) };
}

/** 教材改過之後，用 ID 找行；找不到再用文字找 */
export function lineFinder(m: Material): (r: { lineId: string; text: string }) => Line | undefined {
  const all = allLines(m);
  const byId = new Map(all.map((l) => [l.id, l]));
  const byText = new Map(all.map((l) => [lineText(l), l]));
  return (r) => { const l = byId.get(r.lineId); return l && lineText(l) === r.text ? l : byText.get(r.text) ?? l; };
}

// ── 寫回文字，編輯用 ────────────────────────────────────

const withChords = (text: string, chords: ChordAt[], gaps: number[] = []): string => {
  let out = '';
  for (let i = 0; i <= text.length; i++) {
    if (gaps.includes(i)) out += ' ';
    for (const c of chords) if (Math.min(c.at, text.length) === i) out += `[${c.chord}]`;
    out += text[i] ?? '';
  }
  return out;
};
const gapsOf = (l: Line | undefined): number[] => {
  if (l?.type !== 'chunks') return [];
  let n = 0;
  return l.chunks.slice(0, -1).map((c) => (n += c.thai.length));
};

export function chartText(m: Material | undefined): string {
  const all = chartsOf(m);
  if (!m || !all.length) {
    const secs = (m?.sections ?? []).filter((s) => s.lines.length);
    return ['# Intro\n', ...secs.map((s) => `# ${fullTitle(s)}\n${s.lines.map((l) => withChords(lineText(l), [], gapsOf(l))).join('\n')}\n`),
      ...(secs.some((s) => /outro|ending|尾/i.test(fullTitle(s))) ? [] : ['# Outro\n'])].join('\n');
  }
  return all.map((c) => (c.name ? `=== ${c.name} ===\n\n` : '') + oneText(m, c)).join('\n');
}

function oneText(m: Material, c: Chart): string {
  const find = lineFinder(m);
  const head = [c.key && `Key: ${c.key}`, c.capo && `Capo: ${c.capo}`, c.tempo && `Tempo: ${c.tempo}`, c.time && `Time: ${c.time}`, c.shift && `移調: ${c.shift}`, ...Object.entries(c.shapes ?? {}).map(([k, v]) => `${k} = ${v}`)].filter(Boolean);
  return [...(head.length ? [`${head.join('\n')}\n`] : []), ...c.sections.map((s) => `# ${s.title}\n${s.rows.map((r) => {
    if (r.kind === 'bars') return r.text;
    if (r.kind === 'note') return `> ${r.text}`;
    if (r.kind === 'tab') return `${r.lines.join('\n')}\n`;
    if (r.kind === 'text') return withChords(r.text, r.chords);
    const l = find(r);
    const text = l ? lineText(l) : r.text;
    return withChords(text, r.chords, gapsOf(l));
  }).join('\n')}\n`)].join('\n');
}

/** 還沒有教材時，用譜上的歌詞建立只有原文的教材，之後再補拼音和中文 */
export function sectionsFromChart(chart: Chart): Section[] {
  return chart.sections.map((s) => ({
    id: `s-${uuid()}`, title: s.title,
    lines: s.rows.flatMap((r): Line[] => (r.kind !== 'text' ? [] : /[\u0e00-\u0e7f]/.test(r.text) ? [buildLine(r.text.replace(/\//g, ' '), '', '')] : [{ id: `l-${uuid()}`, type: 'plain', text: r.text, start: null, end: null }])),
  })).filter((s) => s.lines.length);
}

// ── 備份讀回 ────────────────────────────────────────────

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.normalize('NFC').slice(0, max) : '');
const int = (v: unknown, lo: number, hi: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : undefined);

export function cleanChart(raw: unknown): Chart | undefined {
  if (!obj(raw) || !Array.isArray(raw.sections)) return undefined;
  const chords = (v: unknown): ChordAt[] => (Array.isArray(v) ? v : []).slice(0, 100).filter(obj).filter((c) => c.chord === TODO || isChord(str(c.chord, 20))).map((c) => ({ at: int(c.at, 0, 5000) ?? 0, chord: str(c.chord, 20) }));
  const sections = raw.sections.slice(0, 200).filter(obj).map((s, i): ChartSection => ({
    id: `c-${i}`, title: str(s.title, 200) || `段落 ${i + 1}`,
    rows: (Array.isArray(s.rows) ? s.rows : []).slice(0, 1000).filter(obj).flatMap((r): ChartRow[] => {
      if (r.kind === 'bars' || r.kind === 'note') return [{ kind: r.kind, text: str(r.text) }];
      if (r.kind === 'tab') return [{ kind: 'tab', lines: (Array.isArray(r.lines) ? r.lines : []).slice(0, 50).map((x) => str(x)) }];
      if (r.kind === 'text') return [{ kind: 'text', text: str(r.text), chords: chords(r.chords) }];
      return r.kind === 'line' ? [{ kind: 'line', lineId: str(r.lineId, 200), text: str(r.text), chords: chords(r.chords) }] : [];
    }),
  }));
  const shapes = Object.fromEntries(Object.entries(obj(raw.shapes) ? raw.shapes : {}).slice(0, 100).filter((e): e is [string, string] => isChord(e[0]) && /^[x\d]{6}$/.test(String(e[1]))));
  return {
    ...(str(raw.name, 40) && { name: str(raw.name, 40) }), ...(Object.keys(shapes).length && { shapes }),
    ...(str(raw.key, 20) && { key: str(raw.key, 20) }), ...(str(raw.time, 20) && { time: str(raw.time, 20) }),
    ...(int(raw.capo, 0, 24) && { capo: int(raw.capo, 0, 24) }), ...(int(raw.tempo, 1, 400) && { tempo: int(raw.tempo, 1, 400) }),
    ...(int(raw.shift, -11, 11) && { shift: int(raw.shift, -11, 11) }), sections,
  };
}

export function cleanCharts(raw: Record<string, unknown>): Pick<Material, 'charts' | 'chartOn'> {
  const charts = (Array.isArray(raw.charts) ? raw.charts : raw.chart ? [raw.chart] : []).slice(0, 12).map(cleanChart).filter((c) => !!c);
  const on = int(raw.chartOn, 1, charts.length - 1);
  return charts.length ? { charts, ...(on && { chartOn: on }) } : {};
}
