import { useState } from 'react';
import { alsoPerforms, groupOf, groupTracks } from '../domain/catalog';
import { statusOf } from '../domain/material';
import { SongRow } from '../components/songs';
import { attempt, confirmAsk, href, Icon, Link, nav, Sheet } from '../components/ui';
import { dissolveGroup, saveArtist, useLibrary } from '../store/library';
import { countLabel } from './Home';

export function Artist({ id }: { id: string }) {
  const lib = useLibrary();
  const [edit, setEdit] = useState(false);
  const metas = new Map(Object.entries(lib.artists));
  const tracks = Object.values(lib.tracks);
  const g = groupTracks(tracks.filter((t) => groupOf(t) === id), metas, 'count')[0];
  if (!g) return <main className="page"><h1>這個分類沒有歌曲</h1><Link className="btn" to={href()}>回歌庫</Link></main>;
  const all = [...g.songs, ...g.medleys].sort((a, b) => (a.playlistOrder ?? 1e9) - (b.playlistOrder ?? 1e9));
  const has = all.filter((t) => statusOf(lib.materials[t.id]) !== 'none').length;
  const also = alsoPerforms(id, tracks, metas);
  const meta = lib.artists[id];
  return (
    <main className="page">
      <header className="bar"><Link className="icon-btn" to={href()} aria-label="回歌庫"><Icon name="back" /></Link><span />
        <button className="icon-btn" onClick={() => setEdit(true)} aria-label="編輯歌手分類"><Icon name="edit" /></button></header>
      <h1 className="artist-title">{g.name}</h1>
      <p className="muted">{countLabel(g)}，{has ? `${has} 份已有教材` : '還沒有教材'}{meta?.aliases.length ? `。別名：${meta.aliases.join('、')}` : ''}</p>
      <ul className="songs">{all.map((t) => <SongRow key={t.id} t={t} />)}</ul>
      {also.length > 0 && <section><h2>也有演唱</h2><ul className="songs">{also.map((t) => <SongRow key={t.id} t={t} showArtist />)}</ul></section>}
      {edit && <EditArtist id={id} name={g.name} aliases={meta?.aliases ?? []} others={groupTracks(tracks, metas, 'alpha').filter((x) => x.id !== id)} count={all.length} onClose={() => setEdit(false)} />}
    </main>
  );
}

function EditArtist({ id, name, aliases, others, count, onClose }: { id: string; name: string; aliases: string[]; others: { id: string; name: string }[]; count: number; onClose: () => void }) {
  const [n, setN] = useState(name);
  const [a, setA] = useState(aliases.join('、'));
  const [to, setTo] = useState('');
  const save = async () => {
    if (!n.trim() || !await confirmAsk('更新歌手分類', `「${name}」會顯示成「${n.trim()}」。Spotify 的官方演唱者名稱不會變。`, '更新分類')) return;
    if (await attempt(() => saveArtist({ id, displayName: n.trim(), aliases: a.split(/[、,，]/).map((x) => x.trim()).filter(Boolean) }), '分類已更新')) onClose();
  };
  const remove = async () => {
    const target = others.find((x) => x.id === to)!;
    if (!await confirmAsk('併到另一個分類', `「${name}」的 ${count} 首歌會移到「${target.name}」。歌曲和教材都會保留。`, '移過去')) return;
    if (await attempt(() => dissolveGroup(id, to), '歌曲已移過去')) nav(href('artist', to), true);
  };
  return (
    <Sheet title="編輯歌手分類" onClose={onClose}>
      <label className="field">顯示名稱<input value={n} onChange={(e) => setN(e.target.value)} /></label>
      <label className="field">別名，用頓號分開<input value={a} onChange={(e) => setA(e.target.value)} placeholder="例如中文暱稱，搜尋時找得到" /></label>
      <div className="row end"><button className="btn primary" disabled={!n.trim()} onClick={save}>更新分類</button></div>
      <hr />
      <label className="field">把這個分類併到<select value={to} onChange={(e) => setTo(e.target.value)}><option value="">選擇歌手</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <div className="row end"><button className="btn" disabled={!to} onClick={remove}>移過去</button></div>
    </Sheet>
  );
}
