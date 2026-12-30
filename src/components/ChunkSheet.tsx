import { useState } from 'react';
import type { Chunk, Track } from '../domain/types';
import { favOf, getState, saveMaterial, toggleFavorite, useLibrary } from '../store/library';
import { attempt, Sheet, Star } from './ui';

export function ChunkSheet({ track, lineId, index, chunk: c, onClose }: { track: Track; lineId: string; index: number; chunk: Chunk; onClose: () => void }) {
  useLibrary();
  const on = !!favOf(track.id, c.thai);
  const [note, setNote] = useState(c.note ?? '');
  const save = () => {
    const m = getState().materials[track.id];
    const sections = m.sections.map((s) => ({ ...s, lines: s.lines.map((l) => (l.id === lineId && l.type === 'chunks'
      ? { ...l, chunks: l.chunks.map((x, i) => (i === index ? { ...x, note: note.trim() || undefined } : x)) } : l)) }));
    return attempt(() => saveMaterial({ ...m, sections }), '筆記已儲存');
  };
  return (
    <Sheet title="語塊" onClose={onClose}>
      <div className={`big-chunk c${c.color}`}>
        <p className="thai" lang="th">{c.thai || '（泰文待補）'}</p>
        <p className="roman">{c.roman || '拼音待補'}</p>
        <p className="zh">{c.zh || '中文待補'}</p>
      </div>
      {(c.romanNeedsReview || c.romanLegacy) && <p className="notice small">{c.romanNeedsReview && '這個讀音還沒核對。'}{c.romanLegacy && `舊稿寫法：${c.romanLegacy}`}</p>}
      <button className="btn big" aria-pressed={on} disabled={!c.thai} onClick={() => attempt(() => toggleFavorite(track.id, lineId, c), on ? '已取消收藏' : '已收藏語塊')}><Star on={on} />{on ? '取消收藏' : '收藏語塊'}</button>
      <label className="field">詞法或句型筆記<textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="row end"><button className="btn primary" disabled={note.trim() === (c.note ?? '')} onClick={save}>儲存筆記</button></div>
    </Sheet>
  );
}
