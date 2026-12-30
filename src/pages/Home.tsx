import { useMemo, useState } from 'react';
import { groupTracks, searchTracks, type Group } from '../domain/catalog';
import { allLines, fullTitle, statusOf } from '../domain/material';
import type { Track } from '../domain/types';
import { SongRow } from '../components/songs';
import { Ext, href, Icon, Link } from '../components/ui';
import { useLibrary } from '../store/library';
import { setSettings, useSettings } from '../store/settings';

type Filter = 'all' | 'has' | 'none' | 'fav' | 'later';
const FILTERS: [Filter, string][] = [['all', '所有歌曲'], ['has', '有教材'], ['none', '待新增'], ['fav', '收藏'], ['later', '稍後學']];

// 從歌曲頁按上一頁回來時，保留剛才的搜尋與篩選
let remembered: { q: string; f: Filter } = { q: '', f: 'all' };

export function countLabel(g: Group): string {
  return [g.songs.length > 0 && `${g.songs.length} 首`, g.medleys.length > 0 && `${g.medleys.length} 份組曲`].filter(Boolean).join('＋');
}

export function Home() {
  const lib = useLibrary();
  const { sort } = useSettings();
  const [q, setQ] = useState(remembered.q);
  const [f, setF] = useState(remembered.f);
  remembered = { q, f };
  const tracks = useMemo(() => Object.values(lib.tracks), [lib.tracks]);
  const metas = useMemo(() => new Map(Object.entries(lib.artists)), [lib.artists]);
  const has = (t: Track) => statusOf(lib.materials[t.id]) !== 'none';

  const filtered = useMemo(() => {
    const byFilter = tracks.filter((t) => f === 'all' || (f === 'has' ? has(t) : f === 'none' ? !has(t) : f === 'fav' ? t.user.favorite : t.user.later));
    if (!q.trim()) return byFilter;
    const hit = new Set(searchTracks(byFilter, metas, q).map((t) => t.id));
    // 舊教材名稱（例如 Same Frequency）也找得到
    const lq = q.trim().toLowerCase();
    return byFilter.filter((t) => hit.has(t.id) || String(lib.materials[t.id]?.legacy?.title ?? '').toLowerCase().includes(lq));
  }, [tracks, metas, lib.materials, q, f]);

  const groups = groupTracks(filtered, metas, sort);
  const asSongs = q.trim() !== '' || f !== 'all';
  const recent = Object.values(lib.progress).filter((p) => lib.tracks[p.songId]).sort((a, b) => b.at - a.at);
  const spotify = tracks.filter((t) => t.source === 'spotify').length;
  const custom = tracks.length - spotify;
  const seeded = Object.keys(lib.materials).length > 0;

  return (
    <main className="page home">
      <header className="home-head">
        <h1 className="wordmark">Kay's Thai Songbook</h1>
        <Link to={href('settings')} className="icon-btn" aria-label="設定與備份"><Icon name="gear" /></Link>
      </header>
      <div className="search-row">
        <label className="search"><Icon name="search" size={20} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="歌名、拼音、歌手" aria-label="搜尋歌曲" autoCapitalize="none" autoCorrect="off" />
        </label>
        <Link to={href('add')} className="btn primary add"><Icon name="plus" size={20} />新增歌曲</Link>
      </div>

      {!asSongs && recent[0] && <Continue songId={recent[0].songId} />}
      {!seeded && (
        <p className="notice">還沒有教材。如果你有私人教材檔（materials.seed.json）或備份，可以<Link to={href('settings')}>到設定匯入</Link>。</p>
      )}

      <div className="chips" role="group" aria-label="篩選">
        {FILTERS.map(([k, label]) => <button key={k} className={f === k ? 'chip on' : 'chip'} aria-pressed={f === k} onClick={() => setF(k)}>{label}</button>)}
      </div>

      {asSongs ? (
        <section aria-live="polite">
          <p className="muted small">{filtered.length ? `找到 ${filtered.length} 首` : ''}</p>
          {!filtered.length && <Empty f={f} q={q} />}
          {groups.map((g) => (
            <div key={g.id} className="result-group">
              <h2><Link to={href('artist', g.id)}>{g.name}</Link></h2>
              <ul className="songs">{[...g.songs, ...g.medleys].map((t) => <SongRow key={t.id} t={t} />)}</ul>
            </div>
          ))}
        </section>
      ) : (
        <>
          <section>
            <div className="list-head">
              <h2>{groups.length} 組歌手</h2>
              <button className="link-btn" onClick={() => setSettings({ sort: sort === 'count' ? 'alpha' : 'count' })}>{sort === 'count' ? '依歌曲數排序' : '依字母排序'}</button>
            </div>
            <ul className="artists">
              {groups.map((g) => {
                const all = [...g.songs, ...g.medleys];
                const n = all.filter(has).length;
                return (
                  <li key={g.id}>
                    <Link to={href('artist', g.id)} className="artist-row">
                      <span className="artist-name">{g.name}</span>
                      <span className="artist-count">{countLabel(g)}{n > 0 && `，${n} 份教材`}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="muted small">{spotify} 首 Spotify 歌曲，{custom} 份自訂內容。資料只存在這個瀏覽器，不用登入。</p>
          </section>
          {recent.length > 1 && (
            <section>
              <h2>最近練習</h2>
              <ul className="songs">{recent.slice(1, 6).map((p) => <SongRow key={p.songId} t={lib.tracks[p.songId]} showArtist />)}</ul>
            </section>
          )}
          <section className="shelf">
            <Link to={href('chunks')} className="shelf-link"><b>我的收藏語塊</b><span>{Object.keys(lib.favorites).length} 個</span></Link>
            {Object.values(lib.playlists).map((p) => <Ext key={p.id} url={p.url} className="shelf-link"><b>{p.name}</b><span>Spotify 歌單 <Icon name="out" size={16} /></span></Ext>)}
          </section>
        </>
      )}
    </main>
  );
}

function Continue({ songId }: { songId: string }) {
  const lib = useLibrary();
  const t = lib.tracks[songId];
  const m = lib.materials[songId];
  const p = lib.progress[songId];
  const sec = m?.sections.find((s) => s.lines.some((l) => l.id === p.lineId));
  const n = sec ? sec.lines.findIndex((l) => l.id === p.lineId) + 1 : 0;
  return (
    <Link to={href('song', songId)} className="continue">
      <span className="continue-label">繼續練習</span>
      <span className="song-title">{t.displayTitle}</span>
      <span className="continue-where">{sec ? `${fullTitle(sec)}，第 ${n} 句` : allLines(m).length ? '從頭開始' : '尚未有教材'}</span>
    </Link>
  );
}

function Empty({ f, q }: { f: Filter; q: string }) {
  if (q.trim()) return <p className="empty">找不到「{q}」。可以少打幾個字，或改搜尋歌手。</p>;
  if (f === 'fav') return <p className="empty">還沒有收藏的歌。在歌曲旁點星號就會出現在這裡。</p>;
  if (f === 'later') return <p className="empty">在歌曲頁選「先收藏，稍後學」，歌就會排到這裡。</p>;
  return <p className="empty">目前沒有符合的歌曲。</p>;
}
