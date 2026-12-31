import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chartOf } from '../domain/chart';
import { alternateHint } from '../domain/io';
import { groupOf, officialUrl, versionPending } from '../domain/catalog';
import { allLines, fullTitle, hasTime, missingCount, shortTitle, STATUS_LABEL, statusOf } from '../domain/material';
import { activeSource, sourceKey } from '../domain/source';
import { lineAt, sectionRange } from '../domain/timing';
import type { Chunk, Track } from '../domain/types';
import { LyricLine } from '../components/ChunkLine';
import { ChunkSheet } from '../components/ChunkSheet';
import { MaterialEditor } from '../components/MaterialEditor';
import { ChartEditor, ChartView } from '../components/GuitarChart';
import { AddMaterial } from '../components/AddMaterial';
import { PlayerBar, SourceSetup } from '../components/PlayerBar';
import { PrintSheet } from '../components/PrintSheet';
import { SongInfo } from '../components/SongInfo';
import { TimingTool } from '../components/TimingTool';
import { FavSong, linkLabel, StatusTag } from '../components/songs';
import { attempt, Ext, href, Icon, Link, nav, toast, Toggle } from '../components/ui';
import { loadAudio, saveProgress, updateUser, useLibrary } from '../store/library';
import * as player from '../store/player';
import { setSettings, useSettings } from '../store/settings';

export function Song({ track: t, view }: { track: Track; view: string }) {
  const lib = useLibrary();
  const m = lib.materials[t.id];
  const status = statusOf(m);
  const [info, setInfo] = useState(false);
  const audioMeta = lib.audioMeta[t.id];
  const source = activeSource(t, !!audioMeta);
  const key = sourceKey(t, !!audioMeta);
  const stageOn = source === 'youtube' && ['learn', 'timing', 'chords', 'chords-edit'].includes(view);
  const reading = view === 'learn' || (view === 'chords' && !!chartOf(m) && status !== 'none');
  const stage = useRef<HTMLDivElement>(null);
  const ps = player.usePlayer();

  // 每首歌各自載入音訊與自己的設定；離開時停掉並記住位置
  useEffect(() => {
    if (!source || (source === 'youtube' && !stageOn)) return;
    let gone = false;
    const old = lib.progress[t.id];
    // 上次的位置和循環只適用同一個錄音
    const p = old && (old.source ?? 'audio') === key ? old : undefined;
    const leave = () => {
      gone = true;
      const s = player.getPlayer();
      if (s.songId === t.id && s.ready) void saveProgress(t.id, { audioPos: s.time, rate: s.rate, loop: s.loop, source: key }, false).catch(() => {});
      player.unload();
    };
    if (source === 'youtube') {
      player.loadYouTube(t.id, stage.current!, t.user.youtubeId!, { pos: p?.audioPos, rate: p?.rate, loop: p?.loop });
      return leave;
    }
    loadAudio(t.id).then((b) => {
      if (gone) return;
      if (b) player.load(t.id, b, { pos: p?.audioPos, rate: p?.rate, loop: p?.loop });
      else toast('找不到這首歌的音訊檔，請重新匯入。', true);
    }).catch(() => toast('音訊讀取失敗，請重新整理。', true));
    return leave;
    // 只在換歌或換檔時重新載入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.id, key, stageOn, audioMeta?.name, audioMeta?.size]);

  // 暫停時存位置，切到背景時也存，避免分頁被系統收掉
  useEffect(() => {
    const save = () => {
      const s = player.getPlayer();
      if (s.songId === t.id && s.ready) void saveProgress(t.id, { audioPos: s.time, rate: s.rate, loop: s.loop, source: key }).catch(() => {});
    };
    if (ps.ready && !ps.playing && ps.time > 0) save();
    const hidden = () => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', hidden);
    return () => document.removeEventListener('visibilitychange', hidden);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.id, key, ps.playing, ps.ready, ps.rate, ps.loop]);

  useEffect(() => { if (status !== 'none') void saveProgress(t.id, {}).catch(() => {}); }, [t.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const related = t.relatedMaterialId && Object.values(lib.materials).find((x) => x.materialId === t.relatedMaterialId && x.songId !== t.id);
  const sub = view !== 'learn';

  return (
    <main className={`page song ${reading && (status !== 'none' || source) ? 'with-bar' : ''}`}>
      <header className="bar">
        <Link className="icon-btn" to={sub ? href('song', t.id) : href('artist', groupOf(t))} aria-label={sub ? '回歌曲' : '回歌手頁'}><Icon name="back" /></Link>
        <span className="bar-title">{sub && t.displayTitle}</span>
        <FavSong t={t} />
        <button className="icon-btn" onClick={() => setInfo(true)} aria-label="歌曲資料"><Icon name="edit" /></button>
      </header>

      {!sub && (
        <div className="song-head">
          <h1 lang="th">{t.displayTitle}</h1>
          {(t.user.nickname || t.romanTitle) && <p className="roman-title">{[t.user.nickname, t.romanTitle].filter(Boolean).join('，')}</p>}
          <p>{t.artist || '歌手待確認'}</p>
          {t.title !== t.displayTitle && <p className="muted small">{t.title}</p>}
          {t.album && t.album !== t.title && <p className="muted small">專輯：{t.album}</p>}
          <div className="row">
            {officialUrl(t) && <Ext url={officialUrl(t)} className="btn">{linkLabel(t)}<Icon name="out" size={18} /></Ext>}
            {!officialUrl(t) && <button className="btn" onClick={() => setInfo(true)}>補上播放連結</button>}
            <StatusTag s={status} />
          </div>
          <VersionNotice t={t} />
          {t.pending && <p className="notice">歌名或歌手還沒確認。<button className="link-btn" onClick={() => setInfo(true)}>補上資料</button></p>}
          {t.learningNote && !related && <p className="muted small">{t.learningNote}</p>}
          {related && <p className="notice">相關組曲教材：<Link to={href('song', related.songId)}>{lib.tracks[related.songId]?.displayTitle}</Link>。那是另一個演唱版本，歌詞和時間碼與這首分開。</p>}
          {t.user.note && <p className="pre small">{t.user.note}</p>}
        </div>
      )}

      {stageOn && <div className="yt" ref={stage} />}

      {view === 'edit' ? <MaterialEditor track={t} />
        : view === 'import' ? <AddMaterial track={t} />
          : view === 'timing' && m && source ? <TimingTool track={t} material={m} />
            : (view === 'print' || view === 'print-chords') && m && status !== 'none' ? <PrintSheet track={t} material={m} guitar={view === 'print-chords'} />
            : view === 'chords-edit' || (view === 'chords' && !reading) ? <ChartEditor track={t} />
            : view === 'timing' ? <p className="empty">要先有教材，再加上 YouTube 影片或音訊檔，才能標記時間。</p>
              : status === 'none' ? <NoMaterial t={t} />
                : <Learn t={t} guitar={view === 'chords'} />}
      {view === 'learn' && status === 'none' && source && <PlayerBar track={t} sections={[]} currentId={undefined} onStep={() => {}} />}
      {info && <SongInfo track={t} onClose={() => setInfo(false)} />}
    </main>
  );
}

function VersionNotice({ t }: { t: Track }) {
  const [open, setOpen] = useState(false);
  if (!t.alternateReleases.length) return null;
  const chosen = t.user.preferredReleaseId ?? t.spotifyTrackId;
  const options = [{ id: t.spotifyTrackId!, album: t.album }, ...t.alternateReleases.map((a) => ({ id: a.spotifyTrackId, album: a.album }))];
  const pick = (id: string) => attempt(() => updateUser(t.id, { versionConfirmed: true, preferredReleaseId: id === t.spotifyTrackId ? undefined : id }), '版本已確認').then((ok) => ok && setOpen(false));
  if (!versionPending(t) && !open) return <p className="muted small">版本已確認。<button className="link-btn" onClick={() => setOpen(true)}>更改</button></p>;
  return (
    <div className="notice">
      <button className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>版本待核對：這首歌有 {options.length} 個發行版本</button>
      {open && (
        <div className="versions">
          <p className="small">選你歌單裡的那一個。之後的播放連結會開這個版本，時間碼也對應它。</p>
          {options.map((o) => (
            <div key={o.id} className="version">
              <span>{o.album || '專輯名稱不明'}{o.id === chosen && t.user.versionConfirmed && '（目前）'}</span>
              <Ext url={`https://open.spotify.com/track/${o.id}`} className="link-btn">試聽</Ext>
              <button className="btn small-btn" onClick={() => pick(o.id)}>是這個</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function NoMaterial({ t }: { t: Track }) {
  const lib = useLibrary();
  return (
    <section className="no-material">
      <p>這首還沒有教材。可以先聽歌，之後有歌詞再補，一次加一句也行。</p>
      <Link className="btn primary big" to={href('song', t.id, 'import')}><Icon name="plus" />新增三語教材</Link>
      <Link className="btn big" to={href('song', t.id, 'chords')}>加入吉他譜</Link>
      <button className="btn big" onClick={() => attempt(() => updateUser(t.id, { later: true }), '已放進「稍後學」').then((ok) => ok && nav(href()))}>先收藏，稍後學</button>
      {t.user.later && <button className="link-btn" onClick={() => attempt(() => updateUser(t.id, { later: undefined }), '已移出「稍後學」')}>移出「稍後學」</button>}
      {!activeSource(t, !!lib.audioMeta[t.id]) && <><h2>跟唱</h2><SourceSetup track={t} /></>}
      {alternateHint(t.spotifyTrackId, Object.values(lib.tracks)) && <p className="muted small">{alternateHint(t.spotifyTrackId, Object.values(lib.tracks))}</p>}
    </section>
  );
}

function Learn({ t, guitar }: { t: Track; guitar: boolean }) {
  const lib = useLibrary();
  const m = lib.materials[t.id];
  const s = useSettings();
  const ps = player.usePlayer();
  const lines = useMemo(() => allLines(m), [m]);
  const saved = lib.progress[t.id]?.lineId;
  const [cur, setCur] = useState<string | undefined>(() => (lines.some((l) => l.id === saved) ? saved : lines[0]?.id));
  const [follow, setFollow] = useState(true);
  const [sheet, setSheet] = useState<{ lineId: string; i: number } | null>(null);
  const favs = useMemo(() => new Set(Object.values(lib.favorites).filter((f) => f.songId === t.id).map((f) => f.thai)), [lib.favorites, t.id]);
  const idx = lines.findIndex((l) => l.id === cur);
  const canPlay = ps.songId === t.id && ps.ready;
  const curRef = useRef(cur);
  curRef.current = cur;

  const scrollTo_ = useCallback((id: string | undefined, block: ScrollLogicalPosition = 'center') => {
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (id) document.getElementById(`line-${id}`)?.scrollIntoView({ block, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // 回來時停在上次那句
  useEffect(() => { if (saved && idx > 0) document.getElementById(`line-${saved}`)?.scrollIntoView({ block: 'center' }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 只有標過時間的行才跟著音訊走
  useEffect(() => {
    if (!canPlay || !ps.playing) return;
    const l = lineAt(lines, ps.time);
    if (l && l.id !== curRef.current) {
      setCur(l.id);
      if (follow) scrollTo_(l.id);
    }
  }, [canPlay, ps.playing, ps.time, lines, follow, scrollTo_]);

  useEffect(() => {
    const stop = () => { if (player.getPlayer().playing) setFollow(false); };
    addEventListener('wheel', stop, { passive: true });
    addEventListener('touchmove', stop, { passive: true });
    return () => { removeEventListener('wheel', stop); removeEventListener('touchmove', stop); };
  }, []);

  // 停在一句上超過片刻才寫入，播放時不必每句都寫
  useEffect(() => {
    if (!cur || cur === saved) return;
    const id = setTimeout(() => void saveProgress(t.id, { lineId: cur }).catch(() => {}), 300);
    return () => clearTimeout(id);
  }, [cur, saved, t.id]);

  const select = useCallback((id: string) => {
    setCur(id);
    const l = lines.find((x) => x.id === id);
    const p = player.getPlayer();
    if (!l || !p.ready || p.songId !== t.id || !hasTime(l)) return;
    if (p.loop.mode === 'line') player.setLoop({ mode: 'line', a: l.start, b: l.end, targetId: id });
    if (p.loop.mode === 'section') {
      const sec = m.sections.find((x) => x.lines.some((y) => y.id === id))!;
      const r = sectionRange(sec);
      if (r && sec.id !== p.loop.targetId) player.setLoop({ mode: 'section', a: r[0], b: r[1], targetId: sec.id });
    }
    player.seek(l.start!);
  }, [lines, m, t.id]);

  const step = (d: 1 | -1) => {
    const n = lines[Math.min(lines.length - 1, Math.max(0, idx + d))];
    if (!n) return;
    setFollow(true);
    select(n.id);
    scrollTo_(n.id);
  };

  const sheetLine = sheet && lines.find((l) => l.id === sheet.lineId);
  const sheetChunk: Chunk | undefined = sheetLine?.type === 'chunks' ? sheetLine.chunks[sheet!.i] : undefined;
  const missing = missingCount(m);
  const status = statusOf(m);
  const untimed = lines.filter((l) => !hasTime(l)).length;
  const hasSource = !!activeSource(t, !!lib.audioMeta[t.id]);

  return (
    <>
      <nav className="tabs" aria-label="歌曲區域">
        {[['學習', false], ['吉他譜', true]].map(([label, g]) => (g === guitar ? <span key={String(label)} className="tab on" aria-current="page">{label}</span>
          : <Link key={String(label)} className="tab" to={g ? href('song', t.id, 'chords') : href('song', t.id)}>{label}</Link>))}
        <Link className="tab" to={href('song', t.id, 'edit')}>教材編輯</Link>
        <Link className="tab" to={href('song', t.id, 'import')}>新增段落</Link>
      </nav>
      <div className="chips">
        <Toggle on={s.showRoman} onChange={(v) => setSettings({ showRoman: v })}>拼音</Toggle>
        <Toggle on={s.showZh} onChange={(v) => setSettings({ showZh: v })}>中文</Toggle>
        {!guitar && <Toggle on={s.showFull} onChange={(v) => setSettings({ showFull: v })}>全行翻譯</Toggle>}
        {!guitar && <Toggle on={s.focus} onChange={(v) => { setSettings({ focus: v }); if (!v) setTimeout(() => scrollTo_(curRef.current), 0); }}>專注</Toggle>}
        <Link className="btn small-btn" to={href('song', t.id, guitar ? 'print-chords' : 'print')}>匯出 PDF</Link>
      </div>
      {!guitar && (status === 'draft' || status === 'partial' || m.lyricsNeedsReview) && (
        <details className="review-note"><summary>教材說明{missing > 0 && `：${missing} 句有空白欄位`}</summary>
          <p>目前狀態：{STATUS_LABEL[status]}</p>
          {m.legacy?.title ? <p>原教材名稱：{String(m.legacy.title)}</p> : null}
          {m.sourceNote && <p>來源：{m.sourceNote}</p>}
          {m.notes && <p>{m.notes}</p>}
          {typeof m.legacy?.sourceStatus === 'string' && <p>原始備註：{m.legacy.sourceStatus}</p>}
          <p>核對完可以到<Link to={href('song', t.id, 'edit')}>教材編輯</Link>改成「已核對」。</p>
        </details>
      )}
      <nav className="sections-nav" aria-label="段落">
        {guitar ? chartOf(m)!.sections.map((x) => (
          <button key={x.id} className={x.rows.some((r) => r.kind === 'line' && r.lineId === cur) ? 'chip on' : 'chip'} onClick={() => {
            const first = x.rows.find((r) => r.kind === 'line');
            if (first?.kind === 'line' && lines.some((l) => l.id === first.lineId)) select(first.lineId);
            setFollow(true);
            document.getElementById(`sec-${x.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
          }}>{shortTitle({ id: x.id, title: x.title, lines: [] })}</button>
        )) : m.sections.map((x) => (
          <button key={x.id} className={x.lines.some((l) => l.id === cur) ? 'chip on' : 'chip'} onClick={() => {
            if (x.lines[0]) select(x.lines[0].id);
            setFollow(true);
            setTimeout(() => document.getElementById(`sec-${x.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 0);
          }}>{shortTitle(x)}</button>
        ))}
      </nav>
      {hasSource && untimed > 0 && (
        <p className="muted small">{untimed === lines.length ? '這首還沒標時間，歌詞不會跟著音樂走，請自己往下滑。' : `還有 ${untimed} 句沒標時間，唱到那裡歌詞不會跟著走。`}<Link to={href('song', t.id, 'timing')}>標記時間</Link></p>
      )}
      {guitar ? <ChartView m={m} cur={cur} onSelect={select} showRoman={s.showRoman} showZh={s.showZh} /> : <div className={s.focus ? 'lyrics focus' : 'lyrics'}>
        {m.sections.map((x) => {
          return (
            <section key={x.id} id={`sec-${x.id}`}>
              <h2 className="sec-title">{fullTitle(x)}</h2>
              {!x.lines.length && (
                <p className="empty">{x.repeatOf ? <>這段應是重複 {x.repeatOf.map((id) => m.sections.find((y) => y.id === id)).filter((y) => !!y).map((y, i) => <span key={y.id}>{i > 0 && '、'}<button className="link-btn" onClick={() => document.getElementById(`sec-${y.id}`)?.scrollIntoView({ behavior: 'smooth' })}>{shortTitle(y)}</button></span>)}，次序還沒核對，所以先不列歌詞。</> : '這段還沒有歌詞。'}</p>
              )}
              <ol className="lines">
                {x.lines.map((l) => <LyricLine key={l.id} line={l} current={l.id === cur} showRoman={s.showRoman} showZh={s.showZh} showFull={s.showFull} favs={favs}
                  onSelect={() => select(l.id)} onChunk={(_, i) => { setCur(l.id); setSheet({ lineId: l.id, i }); }} />)}
              </ol>
            </section>
          );
        })}
      </div>}
      {!follow && ps.playing && lines.some(hasTime) && <button className="btn primary follow-btn" onClick={() => { setFollow(true); scrollTo_(cur); }}>回到目前這句</button>}
      <PlayerBar track={t} sections={m.sections} currentId={cur} onStep={step} />
      {sheet && sheetChunk && <ChunkSheet track={t} lineId={sheet.lineId} index={sheet.i} chunk={sheetChunk} onClose={() => setSheet(null)} />}
    </>
  );
}
