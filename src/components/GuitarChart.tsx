import { Fragment, useMemo, useRef, useState } from 'react';
import { bare, chartOf, chartsOf, chartText, chordsIn, isChord, lineFinder, parseCharts, pieces, sectionsFromChart, shiftBars, shifter, TODO } from '../domain/chart';
import { allLines, lineText } from '../domain/material';
import type { Chart, ChordAt, Line, Material, Track } from '../domain/types';
import { getState, saveMaterial, useLibrary } from '../store/library';
import { newMaterial } from './MaterialEditor';
import { attempt, FileButton, href, Icon, Link, nav, toast } from './ui';

function Sung({ text, chords, from, last, f }: { text: string; chords: ChordAt[]; from?: number; last?: boolean; f: (c: string) => string }) {
  return (
    <span className="thai sung" lang="th">
      {pieces(text, chords, from, last).map((p, i) => <span key={i} className="piece">{p.chords[0] === TODO ? <b className="chord">​<small className="todo">待補和弦</small></b> : <b className="chord" lang="en">{p.chords.filter((c) => c !== TODO).map(f).join(' ') || '\u00a0'}</b>}<span>{p.text || '\u00a0'}</span></span>)}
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

/** 六弦到一弦由左到右；x 不彈，o 空弦 */
function Shape({ code }: { code: string }) {
  const frets = [...code].map((c) => (c === 'x' ? -1 : +c));
  const top = Math.max(...frets);
  const base = top > 4 ? Math.min(...frets.filter((n) => n > 0)) : 1;
  const x = (i: number) => 14 + i * 9;
  return (
    <svg width="70" height="66" viewBox="0 0 70 66" role="img" aria-label={`指法 ${code}`}>
      <g stroke="currentColor" strokeWidth="1" opacity=".55">
        {frets.map((_, i) => <path key={i} d={`M${x(i)} 14V62`} />)}
        {[0, 1, 2, 3, 4].map((n) => <path key={n} d={`M14 ${14 + n * 12}H59`} strokeWidth={n === 0 && base === 1 ? 3 : 1} />)}
      </g>
      {frets.map((n, i) => (n > 0 ? <circle key={i} cx={x(i)} cy={14 + (n - base) * 12 + 6} r="4" fill="currentColor" />
        : <text key={i} x={x(i)} y="9" textAnchor="middle" fontSize="9" fill="currentColor">{n < 0 ? '×' : '○'}</text>))}
      {base > 1 && <text x="2" y="24" fontSize="10" fill="currentColor">{base}</text>}
    </svg>
  );
}

interface ViewProps { m: Material; cur: string | undefined; onSelect: (id: string) => void; showRoman: boolean; showZh: boolean }
export const chartFacts = (c: Chart): string =>
  [c.key && `Key ${c.key}`, c.capo && `Capo ${c.capo}`, c.tempo && `速度 ${c.tempo}`, c.time].filter(Boolean).join('，');
export function UsedChords({ c, f }: { c: Chart; f: (x: string) => string }) {
  return <div className="used" role="group" aria-label="用到的和弦">{chordsIn(c).map((x) => <span key={x}><b className="chord">{f(x)}</b>{!c.shift && c.shapes?.[x] && <Shape code={c.shapes[x]} />}</span>)}</div>;
}

/** 譜的內容，畫面和列印共用；沒有 onSelect 就是列印 */
export function ChartBody({ m, c, cur, onSelect, showRoman, showZh }: Omit<ViewProps, 'onSelect' | 'cur'> & { c: Chart; cur?: string; onSelect?: (id: string) => void }) {
  const f = useMemo(() => shifter(c), [c]);
  const find = useMemo(() => lineFinder(m), [m]);
  const seen = new Set<string>();
  return (
    <>
      {c.sections.map((s) => (
        <section key={s.id} id={`sec-${s.id}`}>
          <h2 className="sec-title">{s.title}</h2>
          {s.rows.map((r, i) => {
            if (r.kind === 'bars') return <Bars key={i} text={shiftBars(r.text, f)} />;
            if (r.kind === 'note') return <p key={i} className="muted small">{r.text}</p>;
            if (r.kind === 'tab') return <pre key={i} className="tab-lines" tabIndex={0} aria-label="六線譜">{r.lines.join('\n')}</pre>;
            const line = r.kind === 'line' ? find(r) : undefined;
            const id = line && !seen.has(line.id) ? line.id : undefined;
            if (id) seen.add(id);
            return (
              <div key={i} id={id && `line-${id}`} className={line && line.id === cur ? 'line current' : 'line'} aria-current={(line && line.id === cur) || undefined} onClick={() => line && onSelect?.(line.id)}>
                <div className="line-main"><Lyric line={line} text={line ? lineText(line) : r.text} chords={r.chords} f={f} showRoman={showRoman} showZh={showZh} /></div>
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}

export function ChartView({ m, cur, onSelect, showRoman, showZh }: ViewProps) {
  const c = chartOf(m)!;
  const all = chartsOf(m);
  const on = all.indexOf(c);
  const f = useMemo(() => shifter(c), [c]);
  const shift = c.shift ?? 0;
  // 連按時排隊寫入，每次都從最新存好的往上加
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const move = (d: 1 | -1) => { queue.current = queue.current.then(() => attempt(() => {
    const now = getState().materials[m.songId];
    const at = chartOf(now)!;
    const n = Math.max(-11, Math.min(11, (at.shift ?? 0) + d));
    return saveMaterial({ ...now, chart: undefined, charts: chartsOf(now).map((x) => (x === at ? { ...x, shift: n || undefined } : x)) });
  })); };
  const facts = chartFacts(c);
  return (
    <div className="chart">
      {all.length > 1 && <div className="chips" role="group" aria-label="譜的版本">{all.map((x, i) => (
        <button key={i} className={i === on ? 'chip on' : 'chip'} aria-pressed={i === on} onClick={() => attempt(() => saveMaterial({ ...getState().materials[m.songId], chartOn: i }))}>{x.name || `第 ${i + 1} 份`}</button>))}</div>}
      {facts && <p>{facts}</p>}
      <UsedChords c={c} f={f} />
      {shift !== 0 && c.shapes && <p className="muted small">移調後指法不同，先不顯示指法圖。按回 0 就會出現。</p>}
      <div className="row tight">
        <span>移調</span>
        <button className="btn tiny" aria-label="降半音" disabled={shift <= -11} onClick={() => move(-1)}>−</button>
        <output className="time">{shift > 0 ? `+${shift}` : shift}</output>
        <button className="btn tiny" aria-label="升半音" disabled={shift >= 11} onClick={() => move(1)}>+</button>
        <Link className="btn small-btn" to={href('song', m.songId, 'chords-edit')}>編輯吉他譜</Link>
      </div>
      {shift !== 0 && c.sections.some((s) => s.rows.some((r) => r.kind === 'tab')) && <p className="muted small">六線譜的數字不會跟著移調，仍是原調。</p>}
      <ChartBody m={m} c={c} cur={cur} onSelect={onSelect} showRoman={showRoman} showZh={showZh} />
    </div>
  );
}

export function ChartEditor({ track }: { track: Track }) {
  const old = useLibrary().materials[track.id];
  const [start] = useState(() => chartText(old));
  const [text, setText] = useState(start);
  const list = useMemo(() => parseCharts(text, old), [text, old]);
  const music = list.every((r) => r.chords.length > 0 || r.chart.sections.some((s) => s.rows.some((x) => x.kind === 'tab')));

  const file = async (f: File) => {
    if (f.size > 200_000) return toast('檔案太大，這不像是文字譜。', true);
    try { setText(await f.text()); toast('譜已讀入，看一下下面的結果再儲存。'); } catch { toast('檔案讀取失敗，請再選一次。', true); }
  };
  const save = async () => {
    let m = old ?? newMaterial(track.id);
    let charts = list.map((r) => r.chart);
    if (!allLines(m).length) {
      m = { ...m, status: 'partial', sections: sectionsFromChart(charts[0]) };
      charts = parseCharts(text, m).map((r) => r.chart);
    }
    if (await attempt(() => saveMaterial({ ...m, chart: undefined, charts, chartOn: Math.min(m.chartOn ?? 0, charts.length - 1) || undefined }, '更新吉他譜之前'), '吉他譜已儲存')) nav(href('song', track.id, 'chords'));
  };
  const remove = () => attempt(() => saveMaterial({ ...old, chart: undefined, charts: undefined, chartOn: undefined }, '移除吉他譜之前'), '吉他譜已移除').then((ok) => ok && nav(href('song', track.id)));

  return (
    <section className="chart-editor">
      <h1>{chartOf(old) ? '編輯吉他譜' : '加入吉他譜'}</h1>
      <p>選擇譜的文字檔，或直接在歌詞裡打和弦。和弦用中括號，放在要換和弦的那個字前面，例如 <code>[G]สวัส[D]ดี</code>。</p>
      <p className="muted small">段落名稱前面加 #。前奏、間奏、尾奏直接寫和弦，例如 <code>| G | D | Em | C |</code>。六線譜可以整段貼上。還不知道的和弦打 <code>[?]</code>。</p>
      <div className="row"><FileButton accept=".txt,.cho,.pro,.chopro,.crd,text/plain" onFile={file}>選擇譜的檔案</FileButton></div>
      <label className="field">吉他譜<textarea aria-label="吉他譜文字" rows={18} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off" /></label>
      <div role="status">
        {!music && <p className="muted">{list.length > 1 && list.some((r) => r.chords.length) ? '有一份譜還沒有和弦。' : '還沒有和弦。'}</p>}
        {music && list.map((r, i) => (
          <div key={i} className="chart-check">
            {r.chart.name && <h2>{r.chart.name}</h2>}
            <p>找到 {r.chords.length} 種和弦：{r.chords.join('、')}</p>
            {allLines(old).length > 0 && <p>{r.matched} 句歌詞和教材對上了。</p>}
            {r.unmatched.length > 0 && <div className="notice"><p>這 {r.unmatched.length} 句和教材對不上，會照譜上的文字顯示，沒有拼音和中文：</p><ul>{r.unmatched.slice(0, 20).map((x, k) => <li key={k} lang="th">{x}</li>)}</ul></div>}
            {r.uncovered.length > 0 && r.matched > 0 && <div className="notice"><p>教材裡有 {r.uncovered.length} 句不在譜裡，吉他譜不會顯示：</p><ul>{r.uncovered.slice(0, 20).map((x) => <li key={x.id} lang="th">{lineText(x)}</li>)}</ul></div>}
          </div>
        ))}
      </div>
      <div className="row end sticky-actions">
        {chartOf(old) && <button className="btn danger-text" onClick={remove}>移除</button>}
        <button className="btn primary" disabled={!music} onClick={save}><Icon name="music" size={18} />儲存吉他譜</button>
      </div>
    </section>
  );
}
