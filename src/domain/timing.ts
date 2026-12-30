import { hasTime } from './material';
import type { Line, Section } from './types';

export type Times = Record<string, { start: number | null; end: number | null }>;
const r2 = (n: number) => Math.round(n * 100) / 100;

export const timesOf = (lines: Line[]): Times => Object.fromEntries(lines.map((l) => [l.id, { start: l.start, end: l.end }]));

/** 標記第 i 行起點，並把前一行終點預設成同一點。順序不合理就回報原因。 */
export function markStart(ids: string[], times: Times, i: number, at: number): Times | string {
  const t = r2(at);
  const prev = i > 0 ? times[ids[i - 1]] : null;
  if (prev && prev.start !== null && t <= prev.start) return '這個時間早於上一句的起點';
  const next = times[ids[i + 1]];
  if (next && next.start !== null && t >= next.start) return '這個時間晚於下一句的起點，請先清除下一句';
  const cur = times[ids[i]];
  const out: Times = { ...times, [ids[i]]: { start: t, end: next?.start ?? (cur.end !== null && cur.end > t ? cur.end : null) } };
  if (prev && prev.start !== null) out[ids[i - 1]] = { start: prev.start, end: t };
  return out;
}

export function setTime(ids: string[], times: Times, i: number, field: 'start' | 'end', value: number, duration: number): Times | string {
  const v = r2(value);
  const next = { ...times[ids[i]], [field]: v };
  if (v < 0 || v > duration + 0.05) return '時間超出音訊長度';
  if (next.start === null && field === 'end') return '先標記這句的起點';
  if (next.start !== null && next.end !== null && next.end <= next.start) return '終點必須晚於起點';
  const prev = i > 0 ? times[ids[i - 1]] : null;
  const after = times[ids[i + 1]];
  if (field === 'start' && prev && prev.start !== null && v <= prev.start) return '這個時間早於上一句的起點';
  if (field === 'end' && after && after.start !== null && v > after.start) return '終點不能超過下一句的起點';
  const out: Times = { ...times, [ids[i]]: next };
  if (field === 'start' && prev && prev.start !== null && prev.end !== null && prev.end > v) out[ids[i - 1]] = { start: prev.start, end: v };
  return out;
}

export const clearTime = (ids: string[], times: Times, i: number): Times => ({ ...times, [ids[i]]: { start: null, end: null } });

export const applyTimes = (sections: Section[], times: Times): Section[] =>
  sections.map((s) => ({ ...s, lines: s.lines.map((l) => (times[l.id] ? { ...l, ...times[l.id] } : l)) }));

export function lineAt(lines: Line[], t: number): Line | undefined {
  return lines.find((l) => hasTime(l) && t >= l.start! && t < l.end!);
}

export function validRange(a: number | null, b: number | null, duration: number): string | null {
  if (a === null || b === null) return 'A、B 兩點都要設定';
  if (a < 0 || b > duration + 0.05) return 'A–B 超出音訊長度';
  if (a >= b) return 'A 必須早於 B';
  if (b - a < 0.2) return 'A–B 至少要 0.2 秒';
  return null;
}

export function sectionRange(s: Section): [number, number] | null {
  if (!s.lines.length || !s.lines.every(hasTime)) return null;
  return [s.lines[0].start!, s.lines.at(-1)!.end!];
}
