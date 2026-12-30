import { useCallback, useEffect, useRef, useState } from 'react';
import { buildLine, fullTitle, hasTime, mergeChunk, missingCount, move, splitChunk, statusOf } from '../domain/material';
import { uuid } from '../domain/text';
import type { Chunk, Line, Material, Section, StoredStatus, Track } from '../domain/types';
import { exportMaterial } from '../domain/io';
import { deleteMaterial, getState, saveMaterial, useLibrary } from '../store/library';
import { Chunks } from './ChunkLine';
import { StatusTag } from './songs';
import { attempt, confirmAsk, download, href, Icon, Link, nav, toast, when } from './ui';

export const newMaterial = (songId: string, sections: Section[] = []): Material => ({
  schemaVersion: 2, songId, materialId: `m-${uuid()}`, status: 'partial', sourceNote: '', sections, updatedAt: Date.now(),
});
const COLORS = ['深藍', '深綠', '紫', '玫瑰', '深橙'];

export function MaterialEditor({ track }: { track: Track }) {
  const lib = useLibrary();
  const [m, setM] = useState<Material>(() => lib.materials[track.id] ?? newMaterial(track.id));
  const [open, setOpen] = useState<string | null>(null);
  const [state, setState] = useState<'saved' | 'saving' | 'failed' | 'idle'>('idle');
  const latest = useRef(m);
  const dirty = useRef(false);
  const backedUp = useRef(false);
  const timer = useRef(0);
  const before = useRef(lib.materials[track.id]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    const first = !backedUp.current;
    backedUp.current = true;
    try {
      await saveMaterial(latest.current, first ? '這次編輯之前' : undefined);
      setState(dirty.current ? 'saving' : 'saved');
    } catch {
      dirty.current = true;
      if (first) backedUp.current = false;
      setState('failed');
      toast('教材沒有存進去。請先匯出這首教材，再檢查瀏覽器空間。', true);
    }
  }, []);
  // 切到別的 App 或離開頁面時馬上存，不等計時
  useEffect(() => {
    const f = () => { if (document.hidden) void flush(); };
    document.addEventListener('visibilitychange', f);
    return () => { document.removeEventListener('visibilitychange', f); void flush(); };
  }, [flush]);

  const change = (next: Material) => {
    latest.current = next;
    setM(next);
    dirty.current = true;
    setState('saving');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 500);
  };
  const setSection = (si: number, s: Section) => change({ ...m, sections: m.sections.map((x, i) => (i === si ? s : x)) });
  const setLines = (si: number, lines: Line[]) => setSection(si, { ...m.sections[si], lines });
  const addLine = (si: number, at: number, line: Line) => {
    setLines(si, [...m.sections[si].lines.slice(0, at), line, ...m.sections[si].lines.slice(at)]);
    setOpen(line.id);
  };
  const addSection = () => {
    const l = buildLine('', '', '');
    change({ ...m, sections: [...m.sections, { id: `s-${uuid()}`, title: m.sections.length ? '新段落' : '主歌', lines: [l] }] });
    setOpen(l.id);
  };
  const versions = Object.values(lib.versions).filter((v) => v.songId === track.id).sort((a, b) => b.savedAt - a.savedAt);
  const restore = async (x: Material, label: string) => {
    if (!await confirmAsk('還原教材', `會換回「${label}」的內容。現在這份也會留在前一版本裡。`, '還原')) return;
    await flush();
    if (await attempt(() => saveMaterial(x, '還原之前'), '已還原')) {
      latest.current = getState().materials[track.id];
      setM(latest.current);
      setState('saved');
    }
  };

  return (
    <div className="editor">
      <h1>教材編輯</h1>
      <p className="row"><StatusTag s={statusOf(m)} /><span className="muted small" role="status">{{ idle: '改動會自動儲存', saving: '正在儲存…', saved: '已儲存', failed: '儲存失敗' }[state]}</span></p>
      <div className="row">
        <Link className="btn" to={href('song', track.id, 'import')}>貼上或匯入</Link>
        {before.current && before.current !== lib.materials[track.id] && <button className="btn" onClick={() => restore(before.current!, '這次編輯之前')}>還原到編輯前</button>}
      </div>

      {m.sections.map((s, si) => (
        <section key={s.id} className="ed-section">
          <div className="ed-sec-head">
            <input value={s.title} onChange={(e) => setSection(si, { ...s, title: e.target.value })} aria-label="段落名稱" />
            <button className="icon-btn" disabled={si === 0} aria-label={`${s.title} 上移`} onClick={() => change({ ...m, sections: move(m.sections, si, -1) })}><Icon name="up" /></button>
            <button className="icon-btn" disabled={si === m.sections.length - 1} aria-label={`${s.title} 下移`} onClick={() => change({ ...m, sections: move(m.sections, si, 1) })}><Icon name="down" /></button>
            <button className="icon-btn" aria-label={`刪除段落 ${s.title}`} onClick={async () => {
              if (!s.lines.length || await confirmAsk('刪除段落', `「${fullTitle(s)}」有 ${s.lines.length} 句，會一起刪除。`, '刪除段落', true)) change({ ...latest.current, sections: latest.current.sections.filter((x) => x.id !== s.id) });
            }}><Icon name="trash" /></button>
          </div>
          {s.lines.map((l, li) => (
            <div key={l.id} className={open === l.id ? 'ed-line open' : 'ed-line'}>
              <button className="ed-preview" aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? null : l.id)}>
                {l.type === 'plain' ? <span className="plain">{l.text || '（空白）'}</span> : <Chunks chunks={l.chunks} />}
              </button>
              {open === l.id && (
                <LineForm line={l} onChange={(x) => setLines(si, s.lines.map((y) => (y.id === l.id ? x : y)))}>
                  <div className="row tight">
                    <button className="btn small-btn" disabled={li === 0} onClick={() => setLines(si, move(s.lines, li, -1))}>上移</button>
                    <button className="btn small-btn" disabled={li === s.lines.length - 1} onClick={() => setLines(si, move(s.lines, li, 1))}>下移</button>
                    <button className="btn small-btn" onClick={() => addLine(si, li + 1, buildLine('', '', ''))}>下面加一句</button>
                    <button className="btn small-btn danger-text" onClick={async () => {
                      if (await confirmAsk('刪除這一句', '這句的歌詞和時間碼會一起刪除。', '刪除這句', true)) {
                        const c = latest.current;
                        change({ ...c, sections: c.sections.map((x) => (x.id === s.id ? { ...x, lines: x.lines.filter((y) => y.id !== l.id) } : x)) });
                      }
                    }}>刪除這句</button>
                  </div>
                </LineForm>
              )}
            </div>
          ))}
          <div className="row tight">
            <button className="btn small-btn" onClick={() => addLine(si, s.lines.length, buildLine('', '', ''))}><Icon name="plus" size={16} />加一句泰文</button>
            <button className="btn small-btn" onClick={() => addLine(si, s.lines.length, { id: `l-${uuid()}`, type: 'plain', text: '', start: null, end: null })}>加一句中英文</button>
          </div>
        </section>
      ))}
      <button className="btn big" onClick={addSection}><Icon name="plus" />加一個段落</button>

      <section>
        <h2>進度與備註</h2>
        <label className="field">教材狀態
          <select value={m.status} onChange={(e) => {
            const status = e.target.value as StoredStatus;
            change({ ...m, status, lyricsNeedsReview: status === 'reviewed' ? false : m.lyricsNeedsReview });
            if (status === 'reviewed' && missingCount(m)) toast(`還有 ${missingCount(m)} 句有空白欄位，補齊前仍會顯示「部分完成」。`);
          }}>
            <option value="partial">部分完成，還會繼續加</option><option value="draft">整首都有了，待核對</option><option value="reviewed">我已核對</option>
          </select></label>
        <label className="field">來源或截圖檔名<input value={m.sourceNote} onChange={(e) => change({ ...m, sourceNote: e.target.value })} /></label>
        <label className="field">備註<textarea rows={3} value={m.notes ?? ''} onChange={(e) => change({ ...m, notes: e.target.value || undefined })} /></label>
      </section>

      <div className="row">
        <button className="btn" disabled={!m.sections.length} onClick={() => download(`kays-thai-songbook-material-${track.id.replace(/[^\w-]/g, '-')}.json`, exportMaterial(m, track))}>匯出這首教材</button>
        {lib.materials[track.id] && <button className="btn danger-text" onClick={async () => {
          if (!await confirmAsk('刪除整份教材', `「${track.displayTitle}」的歌詞、拼音、翻譯和時間碼都會刪除。歌曲會留著，之後可以從前一版本還原。`, '刪除教材', true)) return;
          clearTimeout(timer.current);
          dirty.current = false;
          if (await attempt(() => deleteMaterial(track.id), '教材已刪除')) nav(href('song', track.id));
        }}>刪除教材</button>}
      </div>
      {versions.length > 0 && (
        <details><summary>前一版本（{versions.length}）</summary>
          <ul className="plain-list">{versions.map((v) => <li key={v.id}><span>{when(v.savedAt)}，{v.reason}<br /><small className="muted">{v.material.sections.reduce((n, s) => n + s.lines.length, 0)} 句</small></span><button className="btn small-btn" onClick={() => restore(v.material, `${when(v.savedAt)} ${v.reason}`)}>還原</button></li>)}</ul>
        </details>
      )}
    </div>
  );
}

function LineForm({ line: l, onChange, children }: { line: Line; onChange: (l: Line) => void; children: React.ReactNode }) {
  if (l.type === 'plain') {
    return <div className="ed-form"><label className="field">中文或英文歌詞<input value={l.text} onChange={(e) => onChange({ ...l, text: e.target.value })} /></label><NoteField l={l} onChange={onChange} />{children}</div>;
  }
  const set = (chunks: Chunk[]) => onChange({ ...l, chunks });
  const put = (i: number, p: Partial<Chunk>) => set(l.chunks.map((c, k) => (k === i ? { ...c, ...p } : c)));
  return (
    <div className="ed-form">
      <p className="muted small">要拆開語塊，在三個欄位想切的地方打 /，再按「拆分」。</p>
      {l.chunks.map((c, i) => (
        <fieldset key={i} className={`ed-chunk c${c.color}`}>
          <legend>語塊 {i + 1}</legend>
          <input className="thai" lang="th" value={c.thai} placeholder="泰文" aria-label={`語塊 ${i + 1} 泰文`} onChange={(e) => put(i, { thai: e.target.value })} />
          <input className="roman" value={c.roman} placeholder="拼音" aria-label={`語塊 ${i + 1} 拼音`} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => put(i, { roman: e.target.value })} />
          <input className="zh" value={c.zh} placeholder="中文" aria-label={`語塊 ${i + 1} 中文`} onChange={(e) => put(i, { zh: e.target.value })} />
          {c.romanLegacy && <p className="muted small">舊稿寫法：{c.romanLegacy}</p>}
          {c.romanNeedsReview !== undefined && <label className="check"><input type="checkbox" checked={c.romanNeedsReview} onChange={(e) => put(i, { romanNeedsReview: e.target.checked })} />讀音待核對</label>}
          <div className="colors" role="group" aria-label="顏色">{COLORS.map((n, k) => <button key={k} className={`dot c${k}`} aria-label={n} aria-pressed={c.color === k} onClick={() => put(i, { color: k })} />)}</div>
          <div className="row tight">
            <button className="btn small-btn" onClick={() => { const r = splitChunk(l.chunks, i); if (r) set(r); else toast('先在泰文欄位想切開的地方打 /，再按「拆分」。'); }}>拆分</button>
            <button className="btn small-btn" disabled={i === l.chunks.length - 1} onClick={() => set(mergeChunk(l.chunks, i))}>和下一塊合併</button>
            <button className="btn small-btn" disabled={i === 0} aria-label={`語塊 ${i + 1} 往前`} onClick={() => set(move(l.chunks, i, -1))}>往前</button>
            <button className="btn small-btn danger-text" disabled={l.chunks.length === 1} onClick={() => set(l.chunks.filter((_, k) => k !== i))}>刪除</button>
          </div>
        </fieldset>
      ))}
      <button className="btn small-btn" onClick={() => set([...l.chunks, { thai: '', roman: '', zh: '', color: ((l.chunks.at(-1)?.color ?? -1) + 1) % 5 }])}><Icon name="plus" size={16} />加一個語塊</button>
      <label className="field">全行翻譯（可不填）<input value={l.translation ?? ''} onChange={(e) => onChange({ ...l, translation: e.target.value || undefined })} /></label>
      <NoteField l={l} onChange={onChange} />
      {hasTime(l) && <p className="muted small">這句已標時間，修改文字不會影響。</p>}
      {children}
    </div>
  );
}

function NoteField({ l, onChange }: { l: Line; onChange: (l: Line) => void }) {
  return (
    <>
      <label className="field">這句的筆記或來源<input value={l.note ?? ''} onChange={(e) => onChange({ ...l, note: e.target.value || undefined })} /></label>
      <label className="check"><input type="checkbox" checked={!!l.needsReview} onChange={(e) => onChange({ ...l, needsReview: e.target.checked || undefined })} />這句待核對</label>
    </>
  );
}
