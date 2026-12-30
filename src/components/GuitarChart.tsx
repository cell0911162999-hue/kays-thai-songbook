import { Fragment, useMemo, useRef, useState } from 'react';
import { bare, chartText, chordsIn, isChord, lineFinder, parseChart, pieces, sectionsFromChart, shiftBars, shifter } from '../domain/chart';
import { allLines, lineText } from '../domain/material';
import type { ChordAt, Line, Material, Track } from '../domain/types';
import { getState, saveMaterial, useLibrary } from '../store/library';
import { newMaterial } from './MaterialEditor';
import { attempt, FileButton, href, Icon, Link, nav, toast } from './ui';

function Sung({ text, chords, from, last, f }: { text: string; chords: ChordAt[]; from?: number; last?: boolean; f: (c: string) => string }) {
  return (
    <span className="thai sung" lang="th">
      {pieces(text, chords, from, last).map((p, i) => <span key={i} className="piece"><b className="chord" lang="en">{p.chords.map(f).join(' ')}</b><span>{p.text || '\u00a0'}</span></span>)}
    </span>
  );
}

function Lyric({ line, text, chords, f, showRoman, showZh }: { line?: Line; text: string; chords: ChordAt[]; f: (c: string) => string; showRoman: boolean; showZh: boolean }) {
  if (line?.type !== 'chunks') return <div className="chunks"><Sung text={text} chords={chords} f={f} /></div>;
  let from = 0;
  return (
    <div className="chunks">
      {line.chunks.map((c, i) => {
        const at = from;
        from += c.thai.length;
        return (
          <span key={i} className={`chunk c${c.color}`}>
            <Sung text={c.thai} chords={chords} from={at} last={i === line.chunks.length - 1} f={f} />
            {showRoman && c.roman && <span className="roman">{c.roman}</span>}
            {showZh && c.zh && <span className="zh">{c.zh}</span>}
          </span>
        );
      })}
    </div>
  );
}

/** 有小節線就排成四格一列，反覆記號照原樣顯示 */
function Bars({ text }: { text: string }) {
  const mark = (s: string) => s.split(/([\s|:]+)/).map((x, i) => (isChord(bare(x)[1]) ? <b key={i} className="chord">{x}</b> : <Fragment key={i}>{x}</Fragment>));
  if (!text.includes('|') || text.includes(':')) return <p className="bars-line">{mark(text)}</p>;
  return <div className="bars">{text.split('|').map((x) => x.trim()).filter(Boolean).map((x, i) => <span key={i}>{mark(x)}</span>)}</div>;
}

interface ViewProps { m: Material; cur: string | undefined; onSelect: (id: string) => void; showRoman: boolean; showZh: boolean }
export function ChartView({ m, cur, onSelect, showRoman, showZh }: ViewProps) {
  const c = m.chart!;
  const f = useMemo(() => shifter(c), [c]);
  const find = useMemo(() => lineFinder(m), [m]);
  const shift = c.shift ?? 0;
  // 連按時排隊寫入，每次都從最新存好的往上加
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const move = (d: 1 | -1) => { queue.current = queue.current.then(() => attempt(() => {
    const now = getState().materials[m.songId];
    const n = Math.max(-11, Math.min(11, (now.chart?.shift ?? 0) + d));
    return saveMaterial({ ...now, chart: { ...now.chart!, shift: n || undefined } });
  })); };
  const facts = [c.key && `Key ${c.key}`, c.capo && `Capo ${c.capo}`, c.tempo && `速度 ${c.tempo}`, c.time].filter(Boolean).join('，');
  const seen = new Set<string>();
  return (
    <div className="chart">
      {facts && <p>{facts}</p>}
      <p className="used" aria-label="用到的和弦">{chordsIn(c).map((x) => <b key={x} className="chord">{f(x)}</b>)}</p>
      <div className="row tight">
        <span>移調</span>
        <button className="btn tiny" aria-label="降半音" disabled={shift <= -11} onClick={() => move(-1)}>−</button>
        <output className="time">{shift > 0 ? `+${shift}` : shift}</output>
        <button className="btn tiny" aria-label="升半音" disabled={shift >= 11} onClick={() => move(1)}>+</button>
        <Link className="btn small-btn" to={href('song', m.songId, 'chords-edit')}>編輯吉他譜</Link>
      </div>
      {shift !== 0 && c.sections.some((s) => s.rows.some((r) => r.kind === 'tab')) && <p className="muted small">六線譜的數字不會跟著移調，仍是原調。</p>}
      {c.sections.map((s) => (
        <section key={s.id} id={`sec-${s.id}`}>
          <h2 className="sec-title">{s.title}</h2>
          {s.rows.map((r, i) => {
            if (r.kind === 'bars') return <Bars key={i} text={shiftBars(r.text, f)} />;
            if (r.kind === 'tab') return <pre key={i} className="tab-lines" tabIndex={0} aria-label="六線譜">{r.lines.join('\n')}</pre>;
            const line = r.kind === 'line' ? find(r) : undefined;
            const id = line && !seen.has(line.id) ? line.id : undefined;
            if (id) seen.add(id);
            return (
              <div key={i} id={id && `line-${id}`} className={line && line.id === cur ? 'line current' : 'line'} aria-current={(line && line.id === cur) || undefined} onClick={() => line && onSelect(line.id)}>
                <div className="line-main"><Lyric line={line} text={line ? lineText(line) : r.text} chords={r.chords} f={f} showRoman={showRoman} showZh={showZh} /></div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

export function ChartEditor({ track }: { track: Track }) {
  const old = useLibrary().materials[track.id];
  const [start] = useState(() => chartText(old));
  const [text, setText] = useState(start);
  const r = useMemo(() => parseChart(text, old), [text, old]);
  const music = r.chords.length > 0 || r.chart.sections.some((s) => s.rows.some((x) => x.kind === 'tab'));

  const file = async (f: File) => {
    if (f.size > 200_000) return toast('檔案太大，這不像是文字譜。', true);
    try { setText(await f.text()); toast('譜已讀入，看一下下面的結果再儲存。'); } catch { toast('檔案讀取失敗，請再選一次。', true); }
  };
  const save = async () => {
    let m = old ?? newMaterial(track.id);
    let chart = r.chart;
    if (!allLines(m).length) {
      m = { ...m, status: 'partial', sections: sectionsFromChart(chart) };
      chart = parseChart(text, m).chart;
    }
    if (await attempt(() => saveMaterial({ ...m, chart }, '更新吉他譜之前'), '吉他譜已儲存')) nav(href('song', track.id, 'chords'));
  };
  const remove = () => attempt(() => saveMaterial({ ...old, chart: undefined }, '移除吉他譜之前'), '吉他譜已移除').then((ok) => ok && nav(href('song', track.id)));

  return (
    <section className="chart-editor">
      <h1>{old?.chart ? '編輯吉他譜' : '加入吉他譜'}</h1>
      <p>選擇譜的文字檔，或直接在歌詞裡打和弦。和弦用中括號，放在要換和弦的那個字前面，例如 <code>[G]สวัส[D]ดี</code>。</p>
      <p className="muted small">段落名稱前面加 #。前奏、間奏、尾奏直接寫和弦，例如 <code>| G | D | Em | C |</code>。六線譜可以整段貼上。</p>
      <div className="row"><FileButton accept=".txt,.cho,.pro,.chopro,.crd,text/plain" onFile={file}>選擇譜的檔案</FileButton></div>
      <label className="field">吉他譜<textarea aria-label="吉他譜文字" rows={18} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off" /></label>
      <div role="status">
        {!music ? <p className="muted">還沒有和弦。</p> : (
          <>
            <p>找到 {r.chords.length} 種和弦：{r.chords.join('、')}</p>
            {allLines(old).length > 0 && <p>{r.matched} 句歌詞和教材對上了。</p>}
          </>
        )}
      </div>
      {music && r.unmatched.length > 0 && <div className="notice"><p>這 {r.unmatched.length} 句和教材對不上，會照譜上的文字顯示，沒有拼音和中文：</p><ul>{r.unmatched.slice(0, 20).map((x, i) => <li key={i} lang="th">{x}</li>)}</ul></div>}
      {music && r.uncovered.length > 0 && r.matched > 0 && <div className="notice"><p>教材裡有 {r.uncovered.length} 句不在譜裡，吉他譜不會顯示：</p><ul>{r.uncovered.slice(0, 20).map((x) => <li key={x.id} lang="th">{lineText(x)}</li>)}</ul></div>}
      <div className="row end sticky-actions">
        {old?.chart && <button className="btn danger-text" onClick={remove}>移除</button>}
        <button className="btn primary" disabled={!music} onClick={save}><Icon name="music" size={18} />儲存吉他譜</button>
      </div>
    </section>
  );
}
