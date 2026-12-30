import { useEffect } from 'react';
import { href, Link, Overlays, useRoute, useScrollReset } from './components/ui';
import { AddSong } from './pages/AddSong';
import { Artist } from './pages/Artist';
import { Home } from './pages/Home';
import { SavedChunks } from './pages/SavedChunks';
import { SettingsPage } from './pages/Settings';
import { Song } from './pages/Song';
import { useLibrary } from './store/library';
import { useSettings } from './store/settings';

function Page() {
  const [page, id, sub] = useRoute();
  useScrollReset([page, id, sub].join('/'));
  const lib = useLibrary();
  if (lib.error) {
    return (
      <main className="page"><h1>歌庫打不開</h1><p>{lib.error}</p>
        <p>資料還在這個瀏覽器裡，沒有被清掉。請關閉其他開著歌庫的分頁，再重新整理。</p>
        <button className="btn primary" onClick={() => location.reload()}>重新整理</button></main>
    );
  }
  if (!lib.ready) return <main className="page"><p role="status">正在打開歌庫…</p></main>;
  if (page === 'artist' && id) return <Artist key={id} id={id} />;
  if (page === 'song' && id && lib.tracks[id]) return <Song key={id} track={lib.tracks[id]} view={sub ?? 'learn'} />;
  if (page === 'song') return <main className="page"><h1>找不到這首歌</h1><p>它可能已經刪除，或併到另一筆了。</p><Link className="btn" to={href()}>回歌庫</Link></main>;
  if (page === 'chunks') return <SavedChunks />;
  if (page === 'add') return <AddSong />;
  if (page === 'settings') return <SettingsPage />;
  return <Home />;
}

export function App() {
  const { theme } = useSettings();
  const lib = useLibrary();
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return (
    <>
      {lib.ready && !lib.persistent && <p className="banner warn-bg">這個瀏覽環境不能保存資料，關掉頁面後的修改會消失。離開前請到設定匯出備份。</p>}
      <Page />
      <Overlays />
    </>
  );
}
