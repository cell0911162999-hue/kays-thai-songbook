import { useEffect, useState } from 'react';
import { chartsOf, shifter } from '../domain/chart';
import { fullTitle, lineZh } from '../domain/material';
import type { Material, Track } from '../domain/types';
import { useSettings } from '../store/settings';
import { Chunks } from './ChunkLine';
import { ChartBody, chartFacts, UsedChords } from './GuitarChart';
import { Toggle } from './ui';

/** 交給瀏覽器列印成 PDF：泰文字形正確、文字可以選取，也不用把歌詞傳到別的地方 */
export function PrintSheet({ track: t, material: m, guitar }: { track: Track; material: Material; guitar: boolean }) {
  const s = useSettings();
  const charts = chartsOf(m);
  const [what, setWhat] = useState(guitar ? (m.chartOn ?? 0) : -1);
  const [roman, setRoman] = useState(s.showRoman);
  const [zh, setZh] = useState(s.showZh);
  const [full, setFull] = useState(false);
  const [two, setTwo] = useState(false);
  const [big, setBig] = useState(false);
  const c = charts[what];
  const label = c ? `吉他譜${c.name ? `（${c.name}）` : ''}` : '歌詞';

  // PDF 的預設檔名取自頁面標題
  useEffect(() => {
    const old = document.title;
    document.title = `${t.displayTitle} ${label}`.replace(/[\\/:*?"<>|]/g, ' ');
    return () => { document.title = old; };
  }, [t.displayTitle, label]);

  return (
    <>
      <div className="print-options">
        <h1>匯出 PDF</h1>
        {charts.length > 0 && <div className="chips" role="group" aria-label="內容">
          {[['歌詞', -1] as const, ...charts.map((x, i) => [x.name ? `吉他譜：${x.name}` : charts.length > 1 ? `吉他譜 ${i + 1}` : '吉他譜', i] as const)].map(([l, i]) => (
            <button key={i} className={what === i ? 'chip on' : 'chip'} aria-pressed={what === i} onClick={() => setWhat(i)}>{l}</button>))}
        </div>}
        <div className="chips" role="group" aria-label="版面">
          <Toggle on={roman} onChange={setRoman}>拼音</Toggle>
          <Toggle on={zh} onChange={setZh}>中文</Toggle>
          {!c && <Toggle on={full} onChange={setFull}>全行翻譯</Toggle>}
          <Toggle on={two} onChange={setTwo}>兩欄省紙</Toggle>
          <Toggle on={big} onChange={setBig}>大字</Toggle>
        </div>
        <button className="btn primary big" onClick={() => window.print()}>列印或存成 PDF</button>
        <p className="muted small">電腦：在列印視窗的「目的地」或「PDF」選單選「儲存為 PDF」。iPhone：在列印畫面按分享，再選「儲存到檔案」。</p>
      </div>
      <article className={`paper${two ? ' two' : ''}${big ? ' large' : ''}${c ? ' chart' : ''}`} aria-label="列印預覽">
        <header>
          <h1 lang="th">{t.displayTitle}</h1>
          <p>{[t.romanTitle, t.artist].filter(Boolean).join('，')}</p>
          {c && <p>{[chartFacts(c), c.shift && `移調 ${c.shift > 0 ? '+' : ''}${c.shift}`].filter(Boolean).join('，')}</p>}
          {c && <UsedChords c={c} f={shifter(c)} />}
        </header>
        <div className="paper-body">
          {c ? <ChartBody m={m} c={c} showRoman={roman} showZh={zh} /> : m.sections.map((x) => (
            <section key={x.id}>
              <h2 className="sec-title">{fullTitle(x)}</h2>
              {!x.lines.length && <p className="muted small">這段的歌詞還沒列出。</p>}
              {x.lines.map((l) => (
                <div key={l.id} className="line">
                  {l.type === 'plain' ? <p className="plain">{l.text}</p> : <Chunks chunks={l.chunks} showRoman={roman} showZh={zh} />}
                  {full && l.type === 'chunks' && <p className="full">{lineZh(l)}</p>}
                </div>
              ))}
            </section>
          ))}
        </div>
      </article>
    </>
  );
}
