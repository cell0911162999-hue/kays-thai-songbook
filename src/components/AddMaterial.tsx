import { useMemo, useState } from 'react';
import { aiPrompt, allLines, lineText, missingCount, parsePasted } from '../domain/material';
import type { Section, Track } from '../domain/types';
import { saveMaterial, useLibrary } from '../store/library';
import { Chunks } from './ChunkLine';
import { ImportPanel } from './ImportPanel';
import { newMaterial } from './MaterialEditor';
import { attempt, copyText, href, Link, nav, Sheet, toast } from './ui';

export function AddMaterial({ track }: { track: Track }) {
  const [tab, setTab] = useState<'paste' | 'json'>('paste');
  const [manual, setManual] = useState<string | null>(null);
  const copy = async () => {
    const text = aiPrompt({ title: track.title, artist: track.artist || '待確認', id: track.id });
    if (await copyText(text)) toast('指令已複製，連同歌詞或截圖一起貼給 ChatGPT 或 Claude');
    else setManual(text);
  };
  return (
    <div>
      <div className="list-head"><h1>新增三語教材</h1><button className="btn" onClick={copy}>複製教材整理指令</button></div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'paste'} className={tab === 'paste' ? 'tab on' : 'tab'} onClick={() => setTab('paste')}>貼上文字</button>
        <button role="tab" aria-selected={tab === 'json'} className={tab === 'json' ? 'tab on' : 'tab'} onClick={() => setTab('json')}>匯入整理結果</button>
        <Link className="tab" to={href('song', track.id, 'edit')}>逐句輸入</Link>
      </div>
      {tab === 'paste' ? <PasteText track={track} /> : (
        <>
          <ol className="steps"><li>按「複製教材整理指令」。</li><li>把指令和你的歌詞文字或截圖，一起貼給 ChatGPT 或 Claude。</li><li>把它回覆的整段內容貼到下面。</li></ol>
          <ImportPanel forSong={track.id} onDone={() => nav(href('song', track.id))} />
        </>
      )}
      {manual && <Sheet title="複製教材整理指令" onClose={() => setManual(null)}><p>瀏覽器不讓網站直接複製，請長按下面的文字全選複製。</p><textarea rows={12} readOnly value={manual} onFocus={(e) => e.target.select()} /></Sheet>}
    </div>
  );
}

function PasteText({ track }: { track: Track }) {
  const lib = useLibrary();
  const old = lib.materials[track.id];
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'auto' | 'original'>('auto');
  const [target, setTarget] = useState(() => old?.sections.at(-1)?.id ?? 'new');
  const [title, setTitle] = useState(old ? '副歌' : '主歌');
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<Section[] | null>(null);
  const seen = useMemo(() => new Set(allLines(old).map(lineText)), [old]);

  const make = () => {
    const into = old?.sections.find((s) => s.id === target);
    const r = parsePasted(text, mode, into?.title ?? (title.trim() || '段落'));
    if (r.length) setPreview(r); else toast('看不到可以加入的歌詞。', true);
  };
  const save = async () => {
    const into = old?.sections.find((s) => s.id === target);
    const base = old ?? newMaterial(track.id);
    let sections = [...base.sections];
    let rest = preview!;
    if (into && rest[0].title === into.title) {
      sections = sections.map((s) => (s.id === into.id ? { ...s, lines: [...s.lines, ...rest[0].lines] } : s));
      rest = rest.slice(1);
    }
    const m = {
      ...base, sections: [...sections, ...rest], status: 'partial' as const,
      sourceNote: [base.sourceNote, source.trim()].filter(Boolean).join('；'),
    };
    const n = preview!.reduce((x, s) => x + s.lines.length, 0);
    if (await attempt(() => saveMaterial(m, '貼上文字之前'), `已加入 ${n} 句`)) nav(href('song', track.id));
  };

  if (preview) {
    const lines = preview.flatMap((s) => s.lines);
    const miss = missingCount(newMaterial(track.id, preview));
    const dup = lines.filter((l) => seen.has(lineText(l))).length;
    return (
      <div>
        <h2>預覽：{lines.length} 句</h2>
        {miss > 0 && <p className="muted small">{miss} 句有空白欄位，會存成「部分完成」，之後可以再補。</p>}
        {dup > 0 && <p className="notice small">有 {dup} 句和現有教材的泰文相同。如果是歌裡重複唱的段落就直接加入；如果是重貼了一次，請回去修改。</p>}
        {preview.map((s) => (
          <section key={s.id}><h3>{s.title}</h3>
            <ol className="lines">{s.lines.map((l) => <li key={l.id} className="line"><div className="line-main">{l.type === 'plain' ? <p className="plain">{l.text}</p> : <Chunks chunks={l.chunks} />}{l.note && <p className="warn small">{l.note}</p>}</div></li>)}</ol></section>
        ))}
        <div className="row end sticky-actions"><button className="btn" onClick={() => setPreview(null)}>回去修改</button><button className="btn primary" onClick={save}>加入教材</button></div>
      </div>
    );
  }
  return (
    <div>
      {old && <label className="field">加到<select value={target} onChange={(e) => setTarget(e.target.value)}>{old.sections.map((s) => <option key={s.id} value={s.id}>{s.title}（接在後面）</option>)}<option value="new">新的段落</option></select></label>}
      {(!old || target === 'new') && <label className="field">段落名稱<input value={title} onChange={(e) => setTitle(e.target.value)} list="section-names" /><datalist id="section-names">{['主歌', '前副歌', '副歌', '橋段', '尾段'].map((x) => <option key={x} value={x} />)}</datalist></label>}
      <label className="field">歌詞文字<textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder={'สวัสดี / คุณ\nsà-wàt-dii / kun\n你好 / 你'} /></label>
      <div className="chips"><button className={mode === 'auto' ? 'chip on' : 'chip'} aria-pressed={mode === 'auto'} onClick={() => setMode('auto')}>泰文、拼音、中文</button><button className={mode === 'original' ? 'chip on' : 'chip'} aria-pressed={mode === 'original'} onClick={() => setMode('original')}>只有原文</button></div>
      <p className="muted small">{mode === 'auto' ? '三行一組，或每行用 tab 或 | 分三欄。用 / 隔開語塊，三行的 / 數量要相同。缺拼音或中文也可以先存。' : '每一行存成一句，拼音和中文之後再補。'}另起一行寫 [副歌] 可以分段。</p>
      <label className="field">來源或截圖檔名（可不填）<input value={source} onChange={(e) => setSource(e.target.value)} /></label>
      <div className="row end"><button className="btn primary" disabled={!text.trim()} onClick={make}>預覽</button></div>
    </div>
  );
}
