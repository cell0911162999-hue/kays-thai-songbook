import { useState } from 'react';
import type { Parsed } from '../domain/io';
import { allLines, hasTime, MAX_JSON, missingCount, STATUS_LABEL, statusOf } from '../domain/material';
import { formatBytes } from '../domain/text';
import { applyImport, defaultConflict, mergeMaterial, parseText, sameMaterial, useLibrary, type Conflict } from '../store/library';
import { attempt, FileButton, toast } from './ui';

const HOW: [Conflict, string][] = [['keep', '保留舊稿'], ['append', '附加新段'], ['replace', '使用新稿']];

export function ImportPanel({ forSong, onDone }: { forSong?: string; onDone?: () => void }) {
  const lib = useLibrary();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [p, setP] = useState<Parsed | null>(null);
  const [choice, setChoice] = useState<Record<string, Conflict>>({});
  const [times, setTimes] = useState(false);

  const parse = (src: string) => {
    setError('');
    try {
      const r = parseText(src, forSong);
      setP(r);
      setTimes(r.trustedTimes);
      setChoice(Object.fromEntries(r.materials.filter((m) => lib.materials[m.songId]).map((m) => [m.songId, defaultConflict(lib.materials[m.songId], m, r.kind)])));
    } catch (e) {
      setError(e instanceof Error ? e.message : '讀不懂這份資料');
    }
  };
  const file = async (f: File) => {
    if (f.size > MAX_JSON) return setError(`檔案有 ${formatBytes(f.size)}，超過 10 MB，不匯入。`);
    try { parse(await f.text()); } catch { setError('檔案讀取失敗，請再選一次。'); }
  };
  const apply = async () => {
    if (await attempt(() => applyImport(p!, choice, times), '匯入完成')) { setP(null); setText(''); onDone?.(); }
  };

  if (!p) {
    return (
      <div>
        <label className="field">{forSong ? '整理好的 JSON' : '貼上 JSON 或 CSV'}<textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} /></label>
        {error && <p className="warn" role="alert">{error}</p>}
        <div className="row"><FileButton accept={forSong ? '.json,application/json' : '.json,.csv,application/json,text/csv'} onFile={file}>選擇檔案</FileButton>
          <button className="btn primary" disabled={!text.trim()} onClick={() => parse(text)}>預覽</button></div>
      </div>
    );
  }
  const fresh = p.tracks.filter((r) => r.state === 'new');
  const dup = p.tracks.filter((r) => r.state === 'dup');
  const timed = p.materials.flatMap(allLines).filter(hasTime).length;
  const effective = fresh.length + dup.length + p.materials.filter((m) => !lib.materials[m.songId] || mergeMaterial(lib.materials[m.songId], m, choice[m.songId])).length + (p.backup ? 1 : 0);
  const name = (id: string) => (lib.tracks[id] ?? p.tracks.find((r) => r.track.id === id)?.track)?.displayTitle ?? id;
  return (
    <div className="import-preview">
      <h2>{p.kind === 'backup' ? '備份內容' : '匯入預覽'}</h2>
      {p.errors.length > 0 && <div className="notice"><p>{p.errors.length} 筆不會匯入：</p><ul>{p.errors.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
      {p.tracks.length > 0 && (
        <>
          <p>新歌曲 {fresh.length} 首，已在歌庫的 {dup.length} 首。{dup.length > 0 && '已在歌庫的只更新官方資料，你的暱稱、筆記、收藏和教材都不動。'}</p>
          {fresh.length > 0 && <ul className="plain-list">{fresh.slice(0, 100).map((r) => <li key={r.track.id}><span>{r.track.displayTitle}<br /><small className="muted">{r.track.artist || '歌手待確認'}{r.missing.length > 0 && `，缺：${r.missing.join('、')}`}</small>{r.hint && <><br /><small className="warn">{r.hint}</small></>}</span></li>)}</ul>}
        </>
      )}
      {p.materials.map((m) => {
        const old = lib.materials[m.songId];
        const same = old && sameMaterial(old, m);
        const how = choice[m.songId];
        const n = allLines(m).length;
        const miss = missingCount(m);
        const result = old && how === 'append' ? allLines(mergeMaterial(old, m, 'append') ?? old).length - allLines(old).length : 0;
        return (
          <div key={m.songId} className="conflict">
            <b>{name(m.songId)}</b>
            <p className="small">{m.sections.length} 段、{n} 句，{STATUS_LABEL[statusOf(m)]}{miss > 0 && `，${miss} 句有空白欄位`}</p>
            {forSong && <ul className="plain-list small">{m.sections.map((s) => <li key={s.id}><span>{s.title}：{s.lines.length} 句</span></li>)}</ul>}
            {same ? <p className="muted small">和現有教材相同，不用匯入。</p> : old && (
              <>
                <p className="small">歌庫裡已有 {allLines(old).length} 句。要怎麼處理？</p>
                <div className="chips">{HOW.map(([k, l]) => <button key={k} className={how === k ? 'chip on' : 'chip'} aria-pressed={how === k} onClick={() => setChoice({ ...choice, [m.songId]: k })}>{l}</button>)}</div>
                <p className="muted small">{how === 'append' ? `會加入 ${result} 句，重複的 ${n - result} 句略過。` : how === 'replace' ? '舊稿會留在「前一版本」，可以還原。' : '這份新稿不會匯入。'}</p>
              </>
            )}
          </div>
        );
      })}
      {timed > 0 && !p.trustedTimes && <label className="check"><input type="checkbox" checked={times} onChange={(e) => setTimes(e.target.checked)} />採用裡面 {timed} 句的時間碼。AI 整理的時間通常是猜的，建議不要勾。</label>}
      {p.backup && <p className="small">另外會補上 {p.backup.favorites.filter((f) => !lib.favorites[f.id]).length} 個收藏語塊，以及較新的練習進度和顯示設定。音訊不在備份裡。</p>}
      <div className="row end sticky-actions"><button className="btn" onClick={() => setP(null)}>取消</button>
        <button className="btn primary" onClick={() => (effective ? apply() : toast('沒有新的內容需要匯入。'))}>確認匯入</button></div>
    </div>
  );
}
