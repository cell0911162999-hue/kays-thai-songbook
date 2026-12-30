import { useState } from 'react';
import { officialUrl, versionPending } from '../domain/catalog';
import { allLines, hasTime } from '../domain/material';
import { activeSource, parseYouTube, youTubeSearch, youTubeUrl } from '../domain/source';
import { formatBytes, formatPrecise, formatTime } from '../domain/text';
import { sectionRange, validRange } from '../domain/timing';
import type { LoopMode, Section, Track } from '../domain/types';
import { deleteAudio, saveAudio, setPlaySource, setYouTube, useLibrary } from '../store/library';
import * as player from '../store/player';
import { linkLabel } from './songs';
import { attempt, confirmAsk, Ext, FileButton, href, Icon, Link, Sheet, toast } from './ui';

const LOOP: Record<LoopMode, string> = { off: '不循環', song: '整首', line: '這一句', section: '這一段', ab: 'A–B' };
const ACCEPT = '.mp3,.m4a,.wav,.ogg,audio/*';
const MAX_AUDIO = 200 * 1024 * 1024;

export async function importAudio(track: Track, f: File): Promise<void> {
  if (!/\.(mp3|m4a|wav|ogg)$/i.test(f.name) && !f.type.startsWith('audio/')) return toast('請選 MP3、M4A、WAV 或 OGG 檔。', true);
  if (f.size > MAX_AUDIO) return toast(`檔案有 ${formatBytes(f.size)}，超過 200 MB 上限。`, true);
  await attempt(() => saveAudio(track.id, f), '音訊已存在這個瀏覽器');
}

export function AudioImport({ track }: { track: Track }) {
  return (
    <div className="audio-import">
      <FileButton accept={ACCEPT} onFile={(f) => importAudio(track, f)}><Icon name="music" size={20} />匯入音訊檔</FileButton>
      <p className="muted small">只匯入你有權使用的檔案。檔案留在這個瀏覽器，不會上傳，也不會放進備份。</p>
    </div>
  );
}

export function YouTubeForm({ track, onDone }: { track: Track; onDone?: () => void }) {
  const [text, setText] = useState('');
  const save = async () => {
    const id = parseYouTube(text);
    if (!id) return toast('看不到 YouTube 影片連結。請在 YouTube 按「分享」，再選「複製連結」。', true);
    if (await attempt(() => setYouTube(track.id, id), '影片已加入')) { setText(''); onDone?.(); }
  };
  return (
    <div>
      <label className="field">YouTube 影片連結<input type="url" value={text} onChange={(e) => setText(e.target.value)} placeholder="https://youtu.be/…" /></label>
      <div className="row"><button className="btn primary" disabled={!text.trim()} onClick={save}>加入影片</button><Ext url={youTubeSearch(track)} className="btn">到 YouTube 找<Icon name="out" size={18} /></Ext></div>
      <p className="muted small">影片在歌詞上方播放，可以逐句循環和調速。影片內容、廣告和能否嵌入由 YouTube 決定。</p>
    </div>
  );
}

/** 還沒有跟唱來源時的兩個選擇 */
export function SourceSetup({ track, onDone }: { track: Track; onDone?: () => void }) {
  return <div className="sources"><YouTubeForm track={track} onDone={onDone} /><hr /><AudioImport track={track} /></div>;
}

function Sources({ track, onClose }: { track: Track; onClose: () => void }) {
  const lib = useLibrary();
  const meta = lib.audioMeta[track.id];
  const vid = track.user.youtubeId;
  const active = activeSource(track, !!meta);
  const [edit, setEdit] = useState(false);
  return (
    <div className="sources">
      <h3>跟唱來源</h3>
      {vid && meta && <><div className="chips">{([['youtube', 'YouTube'], ['audio', '音訊檔']] as const).map(([k, l]) => (
        <button key={k} className={active === k ? 'chip on' : 'chip'} aria-pressed={active === k} onClick={() => attempt(() => setPlaySource(track.id, k)).then((ok) => ok && onClose())}>{l}</button>))}</div>
        <p className="muted small">兩個來源的時間碼分開保存，切換時會各自換回來。</p></>}
      {vid && !edit && (
        <div className="row"><Ext url={youTubeUrl(vid)} className="btn">在 YouTube 開啟<Icon name="out" size={18} /></Ext><button className="btn" onClick={() => setEdit(true)}>換一支影片</button>
          <button className="btn danger-text" onClick={async () => {
            if (await confirmAsk('移除影片', '教材會保留。這支影片的時間碼也會留著，之後加回同一支就會出現。', '移除影片', true) && await attempt(() => setYouTube(track.id, undefined), '影片已移除')) onClose();
          }}>移除影片</button></div>
      )}
      {(!vid || edit) && <YouTubeForm track={track} onDone={onClose} />}
      <hr />
      {meta ? (
        <><p className="muted small">音訊檔：{meta.name}（{formatBytes(meta.size)}）</p>
          <div className="row"><FileButton accept={ACCEPT} onFile={(f) => importAudio(track, f)}>換一個檔案</FileButton>
            <button className="btn danger-text" onClick={async () => {
              if (await confirmAsk('刪除音訊', '只刪除這個瀏覽器裡的音訊檔，教材和時間碼會保留。', '刪除音訊', true) && await attempt(() => deleteAudio(track.id), '音訊已刪除')) onClose();
            }}>刪除音訊</button></div></>
      ) : <AudioImport track={track} />}
    </div>
  );
}

export function PlayerBar({ track, sections, currentId, onStep }: { track: Track; sections: Section[]; currentId: string | undefined; onStep: (d: 1 | -1) => void }) {
  const lib = useLibrary();
  const ps = player.usePlayer();
  const [sheet, setSheet] = useState<'loop' | 'audio' | null>(null);
  const meta = lib.audioMeta[track.id];
  const lines = sections.flatMap((s) => s.lines);
  const steps = (d: 1 | -1, label: string) => (
    <button className="ctl" onClick={() => onStep(d)} disabled={!lines.length || (d < 0 ? lines[0].id === currentId : lines.at(-1)!.id === currentId)} aria-label={label}>
      <Icon name={d < 0 ? 'up' : 'down'} size={26} /><small>{label}</small></button>
  );

  const source = activeSource(track, !!meta);
  if (!source) {
    return (
      <div className="player" role="group" aria-label="聽歌與切換歌詞">
        <div className="ctls">
          {steps(-1, '上一句')}
          {officialUrl(track) ? <Ext url={officialUrl(track)} className="btn primary ext">{linkLabel(track)}<Icon name="out" size={18} /></Ext> : <span className="muted small">還沒有播放連結</span>}
          <button className="ctl" onClick={() => setSheet('audio')} aria-label="加入跟唱來源"><Icon name="music" /><small>跟唱</small></button>
          {steps(1, '下一句')}
        </div>
        {sheet === 'audio' && <Sheet title="跟唱" onClose={() => setSheet(null)}>
          <p>加上 YouTube 影片或音訊檔，就能在這裡播放、調速和循環。</p><SourceSetup track={track} onDone={() => setSheet(null)} /></Sheet>}
      </div>
    );
  }

  const ready = ps.ready && ps.songId === track.id;
  const drag = (v: number) => player.seek(v);
  // YouTube 只保證支援固定幾種速度
  const rates = source === 'youtube' ? [0.5, 0.75, 1] : [0.7, 0.85, 1];
  return (
    <div className="player" role="group" aria-label="播放控制">
      {ps.error && <p className="warn small" role="alert">{ps.error}</p>}
      <div className="seek">
        <span>{formatTime(ps.time)}</span>
        <div className="track-wrap">
          {ready && ['ab', 'line', 'section'].includes(ps.loop.mode) && ps.loop.a !== null && ps.loop.b !== null && (
            <i className="range" style={{ left: `${(ps.loop.a / ps.duration) * 100}%`, width: `${((ps.loop.b - ps.loop.a) / ps.duration) * 100}%` }} />
          )}
          <input type="range" min={0} max={ps.duration || 1} step={0.01} value={ps.time} disabled={!ready} onChange={(e) => drag(+e.target.value)} aria-label="播放進度" aria-valuetext={formatTime(ps.time)} />
        </div>
        <span>{formatTime(ps.duration)}</span>
      </div>
      <div className="ctls">
        <button className={ps.loop.mode === 'off' ? 'ctl' : 'ctl on'} onClick={() => setSheet('loop')} disabled={!ready} aria-label={`循環：${LOOP[ps.loop.mode]}`}><Icon name="loop" /><small>{LOOP[ps.loop.mode]}</small></button>
        {steps(-1, '上一句')}
        <button className="play" onClick={player.toggle} disabled={ps.songId !== track.id || !!ps.error && !ps.ready} aria-label={ps.playing ? '暫停' : '播放'}>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{ps.playing ? <path d="M6 4h4v16H6zM14 4h4v16h-4z" /> : <path d="M7 4l13 8-13 8z" />}</svg>
        </button>
        {steps(1, '下一句')}
        <button className={ps.rate === 1 ? 'ctl' : 'ctl on'} onClick={() => player.setRate(rates[(Math.max(0, rates.indexOf(ps.rate)) + 2) % 3])} disabled={!ready} aria-label={`速度 ${ps.rate} 倍，點一下切換`}><b>{ps.rate}×</b><small>速度</small></button>
      </div>
      {sheet === 'loop' && <LoopSheet track={track} sections={sections} currentId={currentId} onClose={() => setSheet(null)} />}
    </div>
  );
}

function LoopSheet({ track, sections, currentId, onClose }: { track: Track; sections: Section[]; currentId: string | undefined; onClose: () => void }) {
  const ps = player.usePlayer();
  const lib = useLibrary();
  const inAb = ps.loop.mode === 'ab';
  const [a, setA] = useState<number | null>(inAb ? ps.loop.a : null);
  const [b, setB] = useState<number | null>(inAb ? ps.loop.b : null);
  const sec = sections.find((s) => s.lines.some((l) => l.id === currentId));
  const line = sec?.lines.find((l) => l.id === currentId);
  const range = sec && sectionRange(sec);
  const lines = allLines(lib.materials[track.id]);
  const use = (mode: LoopMode, x: number | null = null, y: number | null = null, targetId?: string) => {
    const bad = player.setLoop({ mode, a: x, b: y, targetId });
    if (bad) return toast(bad, true);
    if (x !== null && player.getPlayer().time < x) player.seek(x);
  };
  const bad = validRange(a, b, ps.duration);
  const nudge = (v: number | null, d: number) => (v === null ? null : Math.min(ps.duration, Math.max(0, Math.round((v + d) * 100) / 100)));
  const option = (mode: LoopMode, sub: string, ok: boolean, go: () => void) => (
    <button className={ps.loop.mode === mode ? 'option on' : 'option'} aria-pressed={ps.loop.mode === mode} disabled={!ok} onClick={go}><b>{LOOP[mode]}</b><span>{sub}</span></button>
  );
  const point = (name: string, v: number | null, set: (n: number | null) => void) => (
    <div className="ab-point">
      <b>{name}</b><span className="time">{formatPrecise(v)}</span>
      <button className="btn small-btn" onClick={() => set(Math.round(ps.time * 100) / 100)}>取目前位置</button>
      <span className="nudges">{[-0.5, -0.1, 0.1, 0.5].map((d) => <button key={d} className="btn tiny" disabled={v === null} onClick={() => set(nudge(v, d))} aria-label={`${name} 點 ${d > 0 ? '加' : '減'} ${Math.abs(d)} 秒`}>{d > 0 ? '+' : '−'}{Math.abs(d)}</button>)}</span>
    </div>
  );
  return (
    <Sheet title="循環與來源" onClose={onClose}>
      <div className="options">
        {option('off', '播完就停', true, () => use('off'))}
        {option('song', '從頭再來', true, () => use('song'))}
        {option('line', line && hasTime(line) ? `${formatTime(line.start!)} 到 ${formatTime(line.end!)}` : '這句還沒標時間', !!line && hasTime(line), () => use('line', line!.start, line!.end, line!.id))}
        {option('section', range ? `${formatTime(range[0])} 到 ${formatTime(range[1])}` : '這段時間還沒標完', !!range, () => use('section', range![0], range![1], sec!.id))}
      </div>
      <h3>自訂 A–B</h3>
      <p className="muted small">目前位置 {formatPrecise(ps.time)}</p>
      {point('A', a, setA)}
      {point('B', b, setB)}
      <div className="row">
        <button className="btn" onClick={player.toggle}>{ps.playing ? '暫停' : '播放'}</button>
        <button className="btn primary" disabled={!!bad} onClick={() => use('ab', a, b)}>循環 A–B</button>
        {bad && a !== null && b !== null && <span className="warn small">{bad}</span>}
      </div>
      <hr />
      {!ps.pitchOk && <p className="warn small">這個瀏覽器變速時音高會跟著改變。</p>}
      {lines.length > 0 && <Link className="btn" to={href('song', track.id, 'timing')}>標記每句時間</Link>}
      {activeSource(track, !!lib.audioMeta[track.id]) === 'audio' && versionPending(track) && <p className="muted small">這首歌的版本還沒核對，標時間前要先確認。</p>}
      <hr />
      <Sources track={track} onClose={onClose} />
    </Sheet>
  );
}
