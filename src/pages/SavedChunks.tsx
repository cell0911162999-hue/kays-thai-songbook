import { useState } from 'react';
import { matches } from '../domain/text';
import { href, Icon, Link, Star, Toggle, attempt } from '../components/ui';
import { commit, useLibrary } from '../store/library';

export function SavedChunks() {
  const lib = useLibrary();
  const [q, setQ] = useState('');
  const [song, setSong] = useState('');
  const [hide, setHide] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const all = Object.values(lib.favorites).sort((a, b) => b.addedAt - a.addedAt);
  const list = all.filter((f) => (!song || f.songId === song) && matches([f.thai, f.roman, f.zh, f.note ?? ''], q));
  const songs = [...new Set(all.map((f) => f.songId))].filter((id) => lib.tracks[id]);
  const flip = (id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  return (
    <main className="page">
      <header className="bar"><Link className="icon-btn" to={href()} aria-label="回歌庫"><Icon name="back" /></Link><span /></header>
      <h1>我的收藏語塊</h1>
      {!all.length ? <p className="empty">還沒有收藏。在歌詞裡點任一個彩色語塊，就能收藏到這裡。</p> : (
        <>
          <label className="search"><Icon name="search" size={20} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="拼音、中文或泰文" aria-label="搜尋語塊" autoCapitalize="none" /></label>
          <div className="row">
            <select value={song} onChange={(e) => setSong(e.target.value)} aria-label="依歌曲篩選"><option value="">全部歌曲</option>{songs.map((id) => <option key={id} value={id}>{lib.tracks[id].displayTitle}</option>)}</select>
            <Toggle on={hide} onChange={(v) => { setHide(v); setOpen(new Set()); }}>隱藏中文自測</Toggle>
          </div>
          {!list.length && <p className="empty">沒有符合的語塊。</p>}
          <ul className="cards">
            {list.map((f) => {
              const shown = !hide || open.has(f.id);
              return (
                <li key={f.id} className={`card c${f.color}`}>
                  <button className="card-face" disabled={!hide} onClick={() => flip(f.id)} aria-label={shown ? undefined : `${f.roman}，點一下看中文`}>
                    <span className="thai" lang="th">{f.thai}</span><span className="roman">{f.roman}</span>
                    <span className="zh">{shown ? f.zh : '點一下看中文'}</span>
                    {shown && f.note && <span className="muted small">{f.note}</span>}
                  </button>
                  <button className="icon-btn" aria-label={`取消收藏 ${f.roman}`} onClick={() => attempt(() => commit([{ s: 'favorites', del: f.id }]), '已取消收藏')}><Star on /></button>
                  {lib.tracks[f.songId] && <Link className="card-song" to={href('song', f.songId)}>{lib.tracks[f.songId].displayTitle}</Link>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
