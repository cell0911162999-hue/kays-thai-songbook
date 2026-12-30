import { describe, expect, it } from 'vitest';
import { chartOf, chartText, cleanChart, cleanCharts, isChord, parseChart, parseCharts, pieces, shiftBars, shifter } from '../../src/domain/chart';
import { buildLine, parseMaterial } from '../../src/domain/material';
import type { Material } from '../../src/domain/types';

// 自創例句與隨意和弦，不是任何歌曲
const line = (id: string, thai: string) => ({ ...buildLine(thai, '', ''), id });
const m: Material = { schemaVersion: 2, songId: 'x', materialId: 'm', status: 'draft', sourceNote: '', updatedAt: 0, sections: [
  { id: 'v', title: '主歌', lines: [line('a', 'วันนี้/อากาศดี'), line('b', 'เรา/ไปตลาด')] }, { id: 'c', title: '副歌', lines: [line('c1', 'กิน/ข้าวกัน'), line('c2', 'แล้ว/เจอกัน'), line('c3', 'กิน/ข้าวกัน')] }] };
const rows = (src: string, mat: Material | undefined = m) => parseChart(src, mat).chart.sections.flatMap((s) => s.rows);

it('分得出和弦和一般文字', () => {
  for (const c of ['C', 'F#m7', 'Bbmaj7', 'Dsus4', 'G/B', 'Am7(b5)', 'E7#9', 'C6/9', 'Cadd9', 'B°']) expect(isChord(c), c).toBe(true);
  for (const c of ['H', 'Intro', 'Dad', 'Am I', 'สวัสดี', 'Bridge', 'Go', '']) expect(isChord(c), c).toBe(false);
});
describe('讀譜', () => {
  it('行內和弦，空格和標點不影響對歌詞', () => {
    expect(rows('[G]วันนี้ อา[D]กาศดี!\n[Em]เราไป[C]ตลาด')).toEqual([
      { kind: 'line', lineId: 'a', text: 'วันนี้อากาศดี', chords: [{ at: 0, chord: 'G' }, { at: 8, chord: 'D' }] },
      { kind: 'line', lineId: 'b', text: 'เราไปตลาด', chords: [{ at: 0, chord: 'Em' }, { at: 5, chord: 'C' }] }]);
  });
  it('和弦寫在上一行，泰文上下標不佔寬度', () => {
    expect(rows('G   D\nวันนี้อากาศดี')).toEqual([{ kind: 'line', lineId: 'a', text: 'วันนี้อากาศดี', chords: [{ at: 0, chord: 'G' }, { at: 6, chord: 'D' }] }]);
  });
  it('譜的一行是教材兩行，或教材一行拆成兩行', () => {
    expect(rows('[G]วันนี้อากาศดี [C]เราไปตลาด[D]')).toMatchObject([{ lineId: 'a', chords: [{ at: 0, chord: 'G' }] }, { lineId: 'b', chords: [{ at: 0, chord: 'C' }, { at: 9, chord: 'D' }] }]);
    expect(rows('[G]วันนี้\n[D]อากาศดี')).toMatchObject([{ lineId: 'a', chords: [{ at: 0, chord: 'G' }, { at: 6, chord: 'D' }] }]);
  });
  it('錯一兩個字仍對得上；完全不同的照原文留著', () => {
    const r = parseChart('[G]วันนี่อากาศ[D]ดี\n[C]ฝนตกหนักมาก', m);
    expect(r.chart.sections[0].rows).toMatchObject([{ lineId: 'a', chords: [{ at: 0 }, { at: 11 }] }, { kind: 'text', text: 'ฝนตกหนักมาก' }]);
    expect(r.unmatched).toEqual(['ฝนตกหนักมาก']);
    expect(r.uncovered.map((l) => l.id)).toEqual(['b', 'c1', 'c2', 'c3']);
  });
  it('重複的歌詞依順序對到各自那一行', () => {
    expect(rows('[C]กินข้าวกัน\n[G]แล้วเจอกัน\n[D]กินข้าวกัน').map((r) => r.kind === 'line' && r.lineId)).toEqual(['c1', 'c2', 'c3']);
  });
  it('前奏、尾奏、六線譜、ChordPro 指令', () => {
    const { chart } = parseChart('{key: G}\n{capo: 3}\nTempo: 90\nIntro\n| G | D/F# |\ne|--0--|\nB|--1--|\n{start_of_chorus}\n[G]แล้วเจอกัน\n{end_of_chorus}\nOutro x2: G - D\n', m);
    expect(chart).toMatchObject({ key: 'G', capo: 3, tempo: 90 });
    expect(chart.sections.map((s) => [s.title, s.rows.map((r) => r.kind)])).toEqual([['Intro', ['bars', 'tab']], ['Chorus', ['line']], ['Outro x2', ['bars']]]);
  });
});
it('和弦不會拆開泰文上下標和前置母音', () => {
  expect(pieces('เรา', [{ at: 1, chord: 'G' }])).toEqual([{ chords: ['G'], text: 'เรา' }]);
  expect(pieces('ที่นี่', [{ at: 4, chord: 'G' }])).toEqual([{ chords: [], text: 'ที่' }, { chords: ['G'], text: 'นี่' }]);
  expect(pieces('กข', [{ at: 2, chord: 'D' }])).toEqual([{ chords: [], text: 'กข' }, { chords: ['D'], text: '' }]);
});
it('移調選對升降記號，十二個半音回到原點', () => {
  const at = (key: string, shift: number) => shifter({ key, shift, sections: [] });
  expect(shiftBars('| G | D/F# | (Em7 Am7(b5)) x2 |', at('G', 2))).toBe('| A | E/G# | (F#m7 Bm7(b5)) x2 |');
  expect(['G', 'D/F#', 'Em'].map(at('G', -2))).toEqual(['F', 'C/E', 'Dm']);
  expect(['Am', 'E7'].map(at('Am', 1))).toEqual(['Bbm', 'F7']);
  expect(at('C', 12)('Bb')).toBe('Bb');
});
it('寫回文字再讀，結果相同；備份讀回也相同', () => {
  const src = 'Key: G\nCapo: 2\n# Intro\n| G | D |\n# 主歌\n[G]วันนี้อา[D]กาศดี\n[C]ฝนตกหนักมาก[G]\n# Outro\ne|--0--|\nB|--1--|';
  const chart = { ...parseChart(src, m).chart, shift: -2 };
  expect(parseChart(chartText({ ...m, chart }), m).chart).toEqual(chart);
  expect(cleanChart(JSON.parse(JSON.stringify(chart)))).toEqual(chart);
  expect(parseMaterial(JSON.parse(JSON.stringify({ ...m, chart }))).charts).toEqual([chart]);
  expect(cleanChart({ sections: [{ rows: [{ kind: 'line', chords: [{ at: 'x', chord: '<img>' }] }, { kind: '?' }] }] })!.sections[0].rows).toEqual([{ kind: 'line', lineId: '', text: '', chords: [] }]);
});
it('一個檔案兩份譜：名稱、指法、備註、待補和弦，寫回後相同', () => {
  const src = '=== 簡易版 ===\nCapo: 2\nC = x32010\n# Intro\n> 自由速度\n| C ×2 | Dm C |\n# 主歌\n[C]วันนี้อากาศดี\n[?]เราไปตลาด\n=== 原版 ===\nC#m7: x46454\n# 主歌\n[C#m7]วันนี้อากาศดี';
  const rs = parseCharts(src, m);
  expect(rs.map((r) => [r.chart.name, r.chart.shapes, r.chords])).toEqual([['簡易版', { C: 'x32010' }, ['C', 'Dm']], ['原版', { 'C#m7': 'x46454' }, ['C#m7']]]);
  expect(rs[0].chart.sections[0].rows[0]).toEqual({ kind: 'note', text: '自由速度' });
  expect(rs[0].chart.sections[1].rows[1]).toMatchObject({ lineId: 'b', chords: [{ at: 0, chord: '?' }] });
  const charts = rs.map((r) => r.chart);
  expect(parseCharts(chartText({ ...m, charts }), m).map((r) => r.chart)).toEqual(charts);
  expect(cleanCharts(JSON.parse(JSON.stringify({ charts, chartOn: 1 })))).toEqual({ charts, chartOn: 1 });
  expect(chartOf({ ...m, charts, chartOn: 9 })).toBe(charts[0]);
  expect(cleanCharts({ charts: [], chartOn: 1 })).toEqual({});
});
