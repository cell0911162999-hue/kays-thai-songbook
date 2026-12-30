import { describe, expect, it } from 'vitest';
import { buildLine } from '../../src/domain/material';
import { alignTimes, parseYouTube } from '../../src/domain/source';
import type { Material } from '../../src/domain/types';

describe('YouTube 連結', () => {
  const id = 'AbCdEfGhI_1';
  it.each([`https://www.youtube.com/watch?v=${id}&list=x`, `https://youtu.be/${id}?t=3`, `https://m.youtube.com/watch?v=${id}`, `https://music.youtube.com/watch?v=${id}`, `https://youtube.com/shorts/${id}`, `歌名 https://www.youtube.com/embed/${id}`])('%s', (s) => expect(parseYouTube(s)).toBe(id));
  it('其他網址一律不收', () => {
    for (const s of ['', id, `https://youtube.com.evil.com/watch?v=${id}`, 'https://www.youtube.com/playlist?list=abc', 'https://youtu.be/short', `javascript:https://a/${id}`]) expect(parseYouTube(s)).toBeNull();
  });
});

it('不同錄音的時間碼互不覆蓋，來回切換不遺失', () => {
  const m: Material = { schemaVersion: 2, songId: 'x', materialId: 'm', status: 'draft', sourceNote: '', updatedAt: 0, timeSource: 'audio', sections: [{ id: 's', title: 's', lines: [{ ...buildLine('ก', 'g', '一'), id: 'l', start: 1, end: 2 }] }] };
  const y = alignTimes(m, 'yt:AbCdEfGhI_1');
  expect(y.sections[0].lines[0]).toMatchObject({ start: null, end: null });
  y.sections[0].lines[0] = { ...y.sections[0].lines[0], start: 5, end: 6 };
  const a = alignTimes(y, 'audio');
  expect(a.sections[0].lines[0]).toMatchObject({ start: 1, end: 2 });
  expect(alignTimes(a, 'yt:AbCdEfGhI_1').sections[0].lines[0]).toMatchObject({ start: 5, end: 6 });
});
