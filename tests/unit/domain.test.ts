import { describe, expect, it } from 'vitest';
import { alsoPerforms, deriveGroup, groupTracks, LMSY, MEDLEY_ID, searchTracks } from '../../src/domain/catalog';
import { exportMaterial, mergeTrack, parseCsv, parseImport } from '../../src/domain/io';
import { allLines, appendSections, buildLine, mergeChunk, parseMaterial, parsePasted, shortTitle, splitChunk, statusOf } from '../../src/domain/material';
import { parseSpotify } from '../../src/domain/spotify';
import { matches, safeUrl } from '../../src/domain/text';
import { applyTimes, lineAt, markStart, sectionRange, setTime, timesOf, validRange, type Times } from '../../src/domain/timing';
import type { Material } from '../../src/domain/types';
import catalog from '../../data/catalog.seed.json';
import { rows, seedText, tracks } from './setup';

const none = new Map();
const mat = (o: Partial<Material> = {}): Material => ({ schemaVersion: 2, songId: 'custom:x', materialId: 'm', status: 'draft', sourceNote: '', sections: [], updatedAt: 1, ...o });

describe('歌庫', () => {
  it('47 首 Spotify、21 組歌手，加 1 份自訂組曲', () => {
    const t = tracks();
    expect(t.filter((x) => x.source === 'spotify')).toHaveLength(47);
    expect(t).toHaveLength(48);
    const g = groupTracks(t, none, 'count');
    expect(g).toHaveLength(21);
    for (const a of catalog.artistGroups) expect(g.find((x) => x.id === a.artist)!.songs.map((s) => s.spotifyTrackId).sort()).toEqual([...a.trackIds].sort());
    const n = (id: string) => g.find((x) => x.id === id)!.songs.length;
    expect([n(LMSY), n('Lipta'), n('Plastic Plastic')]).toEqual([6, 7, 3]);
    expect(g.find((x) => x.id === 'PiXXiE')).toMatchObject({ songs: [{ spotifyTrackId: '1tUzD8aO1QpS2TMR067sEM' }], medleys: [{ id: MEDLEY_ID }] });
  });
  it('官方 metadata 原樣保留', () => {
    const t = tracks();
    for (const r of rows) expect(t.find((x) => x.spotifyTrackId === r.spotifyTrackId)).toMatchObject({ title: r.title, artist: r.artist, artists: r.artists, album: r.album });
  });
  it('不打泰文、不打聲調也找得到', () => {
    const t = tracks();
    const find = (q: string) => searchTracks(t, none, q).map((x) => x.displayTitle);
    for (const q of ['khluen', 'kluen', 'khlûen', 'คลื่น', 'คลืน', 'FREQUENCY']) expect(find(q), q).toContain('คลื่น (Frequency)');
    expect(find('dii por gap jai')).toHaveLength(1);
    expect(find('แฟนผมน่ารัก')).toHaveLength(1);
    expect(find('NONT')).toHaveLength(1);
    expect(find('zzzz')).toHaveLength(0);
    expect(matches(['曼谷那首'], '曼谷')).toBe(true);
  });
  it('分類規則：LMSY 不看順序，個人曲歸本人，沿用既有主唱分類', () => {
    const t = tracks();
    expect(deriveGroup(['Sonya Saranphat', 'Lookmhee Punyapat'], t, [])).toBe(LMSY);
    expect(deriveGroup(['Lookmhee Punyapat'], t, [])).toBe('Lookmhee Punyapat');
    expect(deriveGroup(['หลิงหลิง คอง'], t, [])).toBe('Lingling Kwong（หลิงหลิง คอง）');
    expect(alsoPerforms('PURPEECH', t, none).map((x) => x.id)).toEqual(['spotify:2LtSM37UtPQnYDNrWyvSfg']);
    expect(alsoPerforms('Lipta', t, none)).toHaveLength(2);
  });
});

describe('Spotify 連結', () => {
  const id = '4DMKLaXbruMqMbujrsOehU';
  it.each([
    `https://open.spotify.com/track/${id}?si=abc`, `https://open.spotify.com/intl-ja/track/${id}`, `spotify:track:${id}`,
    `Here’s a song for you… JUST RIGHT\nhttps://open.spotify.com/track/${id}`,
  ])('%s', (s) => expect(parseSpotify(s)).toMatchObject({ kind: 'track', id }));
  it('歌單、短網址與不合法輸入', () => {
    expect(parseSpotify('https://open.spotify.com/playlist/ABCDEFGHIJKLMNOPQRSTUV').kind).toBe('playlist');
    expect(parseSpotify('https://spotify.link/AbCd').kind).toBe('short');
    for (const s of ['hello', `https://evil.com/track/${id}`, `https://open.spotify.com.evil.com/track/${id}`, 'https://open.spotify.com/track/abc']) expect(parseSpotify(s).kind).toBe('none');
  });
  it('擋掉危險 scheme', () => {
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl('data:text/html,x')).toBe('');
  });
});

describe('歌曲匯入', () => {
  it('Appendix A 原檔重匯不會重複，使用者欄位不變', () => {
    const t = tracks();
    const p = parseImport(JSON.stringify(catalog), t, [], rows);
    expect(p.tracks.every((x) => x.state === 'dup')).toBe(true);
    const old = { ...t[0], user: { nickname: '沙圖', favorite: true } };
    expect(mergeTrack(old, p.tracks[0].track).user).toEqual({ nickname: '沙圖', favorite: true });
  });
  it('CSV：引號、BOM、缺欄、壞 ID、檔內重複', () => {
    expect(parseCsv('\ufefftitle,artist\r\n"a, ""b""",c')).toEqual([{ title: 'a, "b"', artist: 'c' }]);
    const x = 'A'.repeat(22);
    const p = parseImport(`spotifyTrackId,title,artist,spotifyUrl\n${x},Song,"Lipta, New"\n${'B'.repeat(22)},,\nbad,T,A,\n${x},Song,Lipta,`, tracks(), [], rows);
    expect(p.tracks.map((r) => [r.state, r.track.artistGroup, r.missing])).toEqual([['new', 'Lipta', []], ['new', '歌手待確認', ['歌名', '歌手']]]);
    expect(p.errors).toHaveLength(2);
  });
  it('同名但不同 ID 要分開保留', () => {
    const p = parseImport(JSON.stringify([{ title: 'Same', artist: 'A' }, { title: 'Same', artist: 'A' }]), [], [], []);
    expect(p.tracks).toHaveLength(2);
  });
});

describe('教材 schema', () => {
  const ok = { songId: 'custom:x', sections: [{ id: 'v', title: 'Verse', lines: [{ chunks: [{ thai: 'ก', roman: '', zh: '', color: 9 }] }] }] };
  it('缺欄保留空白並標部分完成', () => {
    const m = parseMaterial(ok);
    expect(statusOf(m)).toBe('partial');
    expect(allLines(m)[0]).toMatchObject({ id: 'v-line-1', start: null, end: null, chunks: [{ thai: 'ก', roman: '', color: 0 }] });
  });
  it('結構不對就拒絕', () => {
    for (const bad of [{}, { sections: 'x' }, { songId: 'a', sections: [{ lines: 'x' }] }, { songId: 'a', sections: [{ lines: [{ type: 'html', text: '' }] }] }, { songId: 'a', sections: [{ lines: [{ type: 'chunks' }] }] }]) expect(() => parseMaterial(bad)).toThrow();
  });
  it('HTML 只當文字；重複行 ID 會改名；無效時間清掉', () => {
    const m = parseMaterial({ songId: 'a', sections: [{ lines: [{ id: 'x', type: 'plain', text: '<img onerror=1>', start: 5, end: 2 }, { id: 'x', type: 'plain', text: 'b' }] }] });
    expect(allLines(m)).toMatchObject([{ text: '<img onerror=1>', start: null }, { id: 'x~2' }]);
  });
  it('AI 回覆外面包了說明和 ``` 也能讀', () => {
    const p = parseImport(`好的：\n\`\`\`json\n${JSON.stringify(ok)}\n\`\`\`\n完成`, tracks(), [], rows, 'custom:whatever-medley');
    expect(p.materials[0].songId).toBe('custom:whatever-medley');
    expect(p.trustedTimes).toBe(false);
    expect(() => parseImport('{"sections": [', [], [], [], 'x')).toThrow(/完整的 JSON/);
  });
  it('狀態只看完整度和使用者核對', () => {
    const l = { ...buildLine('ก', 'g', '一'), start: 0, end: 1 };
    const sections = [{ id: 's', title: 's', lines: [l] }];
    expect(statusOf(undefined)).toBe('none');
    expect(statusOf(mat({ sections }))).toBe('draft');
    expect(statusOf(mat({ sections, status: 'reviewed' }))).toBe('timed');
    expect(statusOf(mat({ sections: [{ id: 's', title: 's', lines: [{ ...l, start: null, end: null }] }], status: 'reviewed' }))).toBe('reviewed');
  });
});

describe.skipIf(!seedText)('既有三份教材', () => {
  const p = seedText ? parseImport(seedText, tracks(), [], rows) : null!;
  it('連到正確曲目，內容一字不差', () => {
    expect(p.materials.map((m) => m.songId)).toEqual([MEDLEY_ID, 'spotify:6HYMWGMGSdUpE3BepLyCGb', 'spotify:4DMKLaXbruMqMbujrsOehU']);
    const src = JSON.parse(seedText!).songs;
    p.materials.forEach((m, i) => {
      expect(statusOf(m)).toBe('draft');
      expect(m.sections).toEqual(src[i].sections);
      const { sections: _, ...head } = src[i];
      for (const [k, v] of Object.entries(head)) expect([k, k in (m.legacy ?? {}) ? m.legacy![k] : (m as unknown as Record<string, unknown>)[k]]).toEqual([k, v]);
      expect(allLines(m).every((l) => l.start === null && l.end === null)).toBe(true);
    });
  });
  it('重匯不增加行', () => {
    for (const m of p.materials) expect(appendSections(m.sections, m.sections)).toMatchObject({ sections: m.sections, added: 0 });
  });
  it('匯出再匯入結果相同', () => {
    const m = p.materials[1];
    const back = parseImport(JSON.stringify(exportMaterial(m, tracks().find((t) => t.id === m.songId)!)), tracks(), [], rows);
    expect(back.materials[0]).toEqual(m);
    expect(back.trustedTimes).toBe(true);
  });
  it('段落短名', () => {
    expect(p.materials[0].sections.map(shortTitle)).toEqual(['Chorus 1', 'Verse 1', 'Chorus 1', 'Chorus 2', 'Verse 2', 'Chorus', 'Chorus 1', 'Chorus 2']);
  });
});

describe('附加與貼上', () => {
  const sec = (id: string, title: string, ...t: string[]) => ({ id, title, lines: t.map((x, i) => ({ ...buildLine(x, 'r', 'z'), id: `${id}-line-${i + 1}` })) });
  it('同段接在後面；ID 撞到但內容不同會換 ID，重複執行仍穩定', () => {
    const a = [sec('v', 'Verse', 'ก', 'ข')];
    const r1 = appendSections(a, [sec('v', 'Verse', 'ค'), sec('c', '副歌', 'ง')]);
    expect(r1.added).toBe(2);
    expect(r1.sections[0].lines.map((l) => l.id)).toEqual(['v-line-1', 'v-line-2', 'v-line-1~2']);
    expect(appendSections(r1.sections, [sec('v', 'Verse', 'ค'), sec('c', '副歌', 'ง')])).toMatchObject({ added: 0, skipped: 2 });
  });
  it('三行一組、三欄、只有原文、分段標題', () => {
    const [v, c] = parsePasted('สวัสดี / คุณ\nsà-wàt-dii / kun\n你好 / 你\n\n[副歌]\nสวัสดี | sà-wàt-dii | 你好\nHello there', 'auto', '主歌');
    expect(v).toMatchObject({ title: '主歌', lines: [{ chunks: [{ thai: 'สวัสดี', roman: 'sà-wàt-dii', zh: '你好', color: 0 }, { thai: 'คุณ', roman: 'kun', zh: '你', color: 1 }] }] });
    expect(c).toMatchObject({ title: '副歌', lines: [{ chunks: [{ roman: 'sà-wàt-dii', zh: '你好' }] }, { type: 'plain', text: 'Hello there' }] });
    expect(parsePasted('สวัสดี\nคุณ', 'original', 'x')[0].lines).toHaveLength(2);
  });
  it('組數不同：不補寫，留空並標待處理', () => {
    const l = buildLine('ก / ข', 'gor', '一/二');
    expect(l).toMatchObject({ needsReview: true, chunks: [{ roman: 'gor' }, { thai: 'ข', roman: '', zh: '二' }] });
  });
  it('拆分與合併', () => {
    const c = [{ thai: 'ก/ข', roman: 'a / b', zh: '一', color: 4, romanLegacy: 'x' }];
    const s = splitChunk(c, 0)!;
    expect(s).toMatchObject([{ thai: 'ก', roman: 'a', zh: '一', color: 4, romanLegacy: 'x' }, { thai: 'ข', roman: 'b', zh: '', color: 0 }]);
    expect(mergeChunk(s, 0)).toMatchObject([{ thai: 'กข', roman: 'a b', zh: '一', color: 4 }]);
    expect(splitChunk([{ thai: 'ก', roman: '', zh: '', color: 0 }], 0)).toBeNull();
  });
});

describe('時間碼', () => {
  const lines = ['a', 'b', 'c'].map((id) => ({ ...buildLine('ก', 'g', '一'), id }));
  const ids = lines.map((l) => l.id);
  const t0 = timesOf(lines);
  it('標起點會接上前一句終點，最後一句另外標', () => {
    let t = markStart(ids, t0, 0, 1) as Times;
    t = markStart(ids, t, 1, 2.345) as Times;
    t = markStart(ids, t, 2, 4) as Times;
    expect(t).toEqual({ a: { start: 1, end: 2.35 }, b: { start: 2.35, end: 4 }, c: { start: 4, end: null } });
    t = setTime(ids, t, 2, 'end', 6, 10) as Times;
    const s = applyTimes([{ id: 's', title: 's', lines }], t);
    expect(sectionRange(s[0])).toEqual([1, 6]);
    expect([0.5, 1, 2.35, 5.9, 6].map((x) => lineAt(s[0].lines, x)?.id)).toEqual([undefined, 'a', 'b', 'c', undefined]);
  });
  it('不合理的順序會說明原因', () => {
    const t = markStart(ids, t0, 0, 3) as Times;
    expect(typeof markStart(ids, t, 1, 2)).toBe('string');
    expect(typeof setTime(ids, t, 0, 'end', 2, 10)).toBe('string');
    expect(typeof setTime(ids, t, 0, 'end', 20, 10)).toBe('string');
    expect(sectionRange({ id: 's', title: 's', lines })).toBeNull();
  });
  it('A–B 範圍', () => {
    expect(validRange(1, 2, 10)).toBeNull();
    for (const [a, b] of [[2, 1], [1, 1], [1, 11], [null, 2], [1, 1.1]] as const) expect(validRange(a, b, 10)).toBeTruthy();
  });
});
