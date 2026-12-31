import { useEffect, useMemo, useRef, useState } from 'react';
import { versionPending } from '../domain/catalog';
import { allLines, fullTitle, lineText } from '../domain/material';
import { activeSource } from '../domain/source';
import { formatPrecise, formatTime } from '../domain/text';
import { applyTimes, clearTime, markStart, setTime, timesOf, type Times } from '../domain/timing';
import type { Material, Track } from '../domain/types';
import { getState, saveMaterial, updateUser } from '../store/library';
import * as player from '../store/player';
import { setSettings, useSettings } from '../store/settings';
import { Chunks } from './ChunkLine';
import { attempt, confirmAsk, href, nav, toast, Toggle } from './ui';

export function TimingTool({ track, material }: { track: Track; material: Material }) {
  const ps = player.usePlayer();
  const s = useSettings();
  const lines = useMemo(() => allLines(material), [material]);
  const ids = useMemo(() => lines.map((l) => l.id), [lines]);
  const [times, setTimes] = useState<Times>(() => timesOf(lines));
  const [undo, setUndo] = useState<{ times: Times; i: number }[]>([]);
  const [i, setI] = useState(() => Math.max(0, lines.findIndex((l) => l.start === null)));
  const listRef = useRef<HTMLOListElement>(null);
  const dirty = undo.length > 0;

  // 標記時從頭到尾播放，先關掉循環
  useEffect(() => { if (ps.ready && player.getPlayer().loop.mode !== 'off') player.setLoop({ mode: 'off', a: null, b: null }); }, [ps.ready]);
  useEffect(() => { listRef.current?.children[i]?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [i]);
  useEffect(() => {
    if (!dirty) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', f);
    return () => removeEventListener('beforeunload', f);
  }, [dirty]);

  // 影片本身就是一個確定的版本，只有音訊檔需要先對版本
  const youtube = activeSource(track, !!getState().audioMeta[track.id]) === 'youtube';
  if (!youtube && versionPending(track)) {
    return (
      <section>
        <h1>標記時間</h1>
        <p>這首歌有不同發行版本，時間碼只適用其中一個。請先確認音訊檔和「{track.album || track.title}」是同一個版本；如果不是，回歌曲頁選正確的版本。</p>
        <div className="row"><button className="btn primary" onClick={() => attempt(() => updateUser(track.id, { versionConfirmed: true }), '版本已確認')}>是同一個版本</button>
          <button className="btn" onClick={() => nav(href('song', track.id))}>回歌曲頁選版本</button></div>
      </section>
    );
  }

  const change = (r: Times | string, next = i) => {
    if (typeof r === 'string') return toast(r, true);
    setUndo((u) => [...u, { times, i }]);
    setTimes(r);
    setI(next);
  };
  const last = i === ids.length - 1;
  const cur = times[ids[i]];
  const markingEnd = last && cur.start !== null && cur.end === null;
  const done = ids.filter((x) => times[x].start !== null && times[x].end !== null).length;
  const nudge = (field: 'start' | 'end', d: number) => cur[field] !== null && change(setTime(ids, times, i, field, cur[field]! + d, ps.duration));
  const save = async () => {
    const m = getState().materials[track.id];
    if (await attempt(() => saveMaterial({ ...m, sections: applyTimes(m.sections, times) }, '標記時間之前'), `已儲存 ${done} 句的時間`)) setUndo([]);
  };
  const leave = async () => {
    if (dirty && !await confirmAsk('還沒儲存', '這次標的時間還沒儲存，離開就會丟掉。', '不儲存，離開', true)) return;
    nav(href('song', track.id));
  };

  return (
    <section className="timing">
      <h1>標記時間</h1>
      <p className="muted small">{youtube ? '播放影片' : '播放音訊'}，每聽到一句開始就按下面的大按鈕。前一句的終點會自動接上。已標 {done}／{ids.length} 句。</p>
      {material.lyricsNeedsReview && <p className="notice small">這份教材的段落與重複次序還沒核對。如果歌裡有重複段落沒列出來，請先到教材編輯補上，再標時間。</p>}
      <div className="chips">
        <Toggle on={s.showRoman} onChange={(v) => setSettings({ showRoman: v })}>拼音</Toggle>
        <Toggle on={s.showZh} onChange={(v) => setSettings({ showZh: v })}>中文</Toggle>
      </div>
      <ol className="timing-list" ref={listRef}>
        {lines.map((l, k) => (
          <li key={l.id} className={k === i ? 'on' : ''}>
            <button onClick={() => setI(k)} aria-current={k === i || undefined}>
              <span className="timing-text">{l.type === 'chunks' ? <Chunks chunks={l.chunks} showRoman={s.showRoman} showZh={s.showZh} /> : lineText(l)}</span>
              <span className="muted small">{fullTitle(material.sections.find((x) => x.lines.includes(l))!)}</span>
              <span className="time">{times[l.id].start === null ? '未標記' : `${formatPrecise(times[l.id].start)} 到 ${formatPrecise(times[l.id].end)}`}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="player">
        {ps.error && <p className="warn small" role="alert">{ps.error}</p>}
        <div className="seek"><span>{formatTime(ps.time)}</span><input type="range" min={0} max={ps.duration || 1} step={0.01} value={ps.time} disabled={!ps.ready} onChange={(e) => player.seek(+e.target.value)} aria-label="播放進度" /><span>{formatTime(ps.duration)}</span></div>
        {(['start', 'end'] as const).map((f) => (
          <div className="ab-point" key={f}><b>{f === 'start' ? '起點' : '終點'}</b><span className="time">{formatPrecise(cur[f])}</span>
            <span className="nudges">{[-0.5, -0.1, 0.1, 0.5].map((d) => <button key={d} className="btn tiny" disabled={cur[f] === null} onClick={() => nudge(f, d)} aria-label={`${f === 'start' ? '起點' : '終點'}${d > 0 ? '加' : '減'} ${Math.abs(d)} 秒`}>{d > 0 ? '+' : '−'}{Math.abs(d)}</button>)}</span></div>
        ))}
        <div className="row tight">
          <button className="btn" disabled={ps.songId !== track.id} onClick={player.toggle}>{ps.playing ? '暫停' : '播放'}</button>
          <button className="btn primary mark" disabled={!ps.ready} onClick={() => (markingEnd ? change(setTime(ids, times, i, 'end', ps.time, ps.duration)) : change(markStart(ids, times, i, player.getPlayer().time), last ? i : i + 1))}>{markingEnd ? '標記最後一句終點' : '標記這句起點'}</button>
        </div>
        <div className="row tight">
          <button className="btn small-btn" disabled={cur.start === null || cur.end === null} onClick={() => player.preview(cur.start!, cur.end!)}>預聽這句</button>
          <button className="btn small-btn" disabled={cur.start === null} onClick={() => change(clearTime(ids, times, i))}>清除</button>
          <button className="btn small-btn" disabled={!dirty} onClick={() => { const u = undo.at(-1)!; setTimes(u.times); setI(u.i); setUndo(undo.slice(0, -1)); }}>撤銷</button>
          <button className="btn small-btn" onClick={leave}>離開</button>
          <button className="btn small-btn primary" disabled={!dirty} onClick={save}>儲存</button>
        </div>
      </div>
    </section>
  );
}
