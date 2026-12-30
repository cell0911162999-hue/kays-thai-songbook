import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { MEDLEY_ID } from '../../src/domain/catalog';
import { allLines, buildLine } from '../../src/domain/material';
import type { Material, Track } from '../../src/domain/types';
import { openDb } from '../../src/store/db';
import * as lib from '../../src/store/library';

const LIPTA = 'spotify:4aMAa266XcIMVxP1jBLs0v';
let n = 0;
let name = '';
const boot = () => lib.init(() => openDb(name), async () => null);
const material = (songId: string, ...thai: string[]): Material => ({
  schemaVersion: 2, songId, materialId: 'm', status: 'partial', sourceNote: '', updatedAt: 0,
  sections: [{ id: 'v', title: '主歌', lines: thai.map((t, i) => ({ ...buildLine(t, 'r', 'z'), id: `v-${i + 1}` })) }],
});
const custom = (id: string): Track => ({ ...lib.getState().tracks[LIPTA], id, source: 'custom', spotifyTrackId: undefined, user: { nickname: '暱稱' } });

beforeEach(async () => { name = `t${n++}`; await boot(); });

describe('資料保存', () => {
  it('重開後資料還在，種子不會重灌', async () => {
    expect(lib.getState().persistent).toBe(true);
    await lib.updateUser(LIPTA, { favorite: true });
    await lib.saveMaterial(material(LIPTA, 'ก'));
    await lib.deleteTrack(MEDLEY_ID);
    await boot();
    expect(Object.keys(lib.getState().tracks)).toHaveLength(47);
    expect(lib.getState().tracks[LIPTA].user.favorite).toBe(true);
    expect(allLines(lib.getState().materials[LIPTA])).toHaveLength(1);
  });
  it('備份 → 改動 → 匯回，不清空也不重複', async () => {
    await lib.saveMaterial(material(LIPTA, 'ก', 'ข'));
    await lib.toggleFavorite(LIPTA, 'v-1', { thai: 'ก', roman: 'r', zh: 'z', color: 0 });
    await lib.updateUser(LIPTA, { nickname: '戀愛許可' });
    const text = JSON.stringify(lib.makeBackup());
    expect(Object.keys(JSON.parse(text)).filter((k) => k.startsWith('audio'))).toEqual([]);
    // 另一支手機：全新歌庫
    name = `other${n}`;
    await boot();
    await lib.updateUser(LIPTA, { note: '本機筆記' });
    const p = lib.parseText(text);
    await lib.applyImport(p, {}, true);
    const s = lib.getState();
    expect(s.tracks[LIPTA].user).toMatchObject({ nickname: '戀愛許可', note: '本機筆記' });
    expect(allLines(s.materials[LIPTA])).toHaveLength(2);
    expect(Object.keys(s.favorites)).toHaveLength(1);
    await lib.applyImport(lib.parseText(text), { [LIPTA]: 'append' }, true);
    expect(allLines(lib.getState().materials[LIPTA])).toHaveLength(2);
    expect(Object.keys(lib.getState().tracks)).toHaveLength(48);
  });
  it('不支援的備份版本要拒絕', () => {
    expect(() => lib.parseText(JSON.stringify({ ...lib.makeBackup(), schemaVersion: 9 }))).toThrow(/版本/);
  });
  it('使用新稿會留前一版；刪歌後可用還原點救回', async () => {
    await lib.saveMaterial(material(LIPTA, 'ก'));
    await lib.applyImport({ kind: 'materials', tracks: [], errors: [], trustedTimes: false, materials: [material(LIPTA, 'ค')] }, { [LIPTA]: 'replace' }, false);
    expect(Object.values(lib.getState().versions)).toHaveLength(1);
    await lib.deleteTrack(LIPTA);
    expect(lib.getState().materials[LIPTA]).toBeUndefined();
    const snap = Object.values(lib.getState().snapshots).find((x) => x.reason.startsWith('刪除'))!;
    await lib.restoreSnapshot(snap.id);
    expect(allLines(lib.getState().materials[LIPTA])).toHaveLength(1);
  });
  it('自訂歌補上重複的官方連結：合併後兩邊教材都在', async () => {
    await lib.putTrack(custom('custom:a'));
    await lib.saveMaterial(material(LIPTA, 'ก'));
    await lib.saveMaterial(material('custom:a', 'ข'));
    await lib.toggleFavorite('custom:a', 'v-1', { thai: 'ข', roman: 'r', zh: 'z', color: 0 });
    await lib.mergeInto('custom:a', lib.getState().tracks[LIPTA]);
    const s = lib.getState();
    expect(s.tracks['custom:a']).toBeUndefined();
    expect(allLines(s.materials[LIPTA])).toHaveLength(2);
    expect(Object.values(s.favorites)[0].songId).toBe(LIPTA);
    expect(s.tracks[LIPTA].user.nickname).toBe('暱稱');
  });
});
