import { useEffect, useState } from 'react';
import { formatBytes } from '../domain/text';
import { ImportPanel } from '../components/ImportPanel';
import { attempt, confirmAsk, download, fileDate, href, Icon, Link, toast, when } from '../components/ui';
import { CATALOG_NOTE, commit, deleteAudio, makeBackup, restoreSnapshot, useLibrary } from '../store/library';
import { setSettings, useSettings } from '../store/settings';

export function SettingsPage() {
  const lib = useLibrary();
  const s = useSettings();
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const [kept, setKept] = useState<boolean | null>(null);
  const audios = Object.values(lib.audioMeta);
  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setUsage({ used: e.usage ?? 0, quota: e.quota ?? 0 })).catch(() => {});
    navigator.storage?.persisted?.().then(setKept).catch(() => {});
  }, [lib.audioMeta]);
  const snaps = Object.values(lib.snapshots).sort((a, b) => b.at - a.at);
  return (
    <main className="page">
      <header className="bar"><Link className="icon-btn" to={href()} aria-label="回歌庫"><Icon name="back" /></Link><span /></header>
      <h1>設定與備份</h1>
      <section>
        <h2>備份</h2>
        <p>{Object.keys(lib.tracks).length} 首歌、{Object.keys(lib.materials).length} 份教材、{Object.keys(lib.favorites).length} 個收藏語塊。備份檔包含這些和時間碼、進度，不含音訊。</p>
        <button className="btn primary big" onClick={() => { download(`kays-thai-songbook-backup-${fileDate()}.json`, makeBackup()); toast('備份檔已產生，請確認有存到檔案裡'); }}>匯出整個歌庫</button>
        <p className="muted small">資料只在這個瀏覽器。清除瀏覽資料或換手機前，請先匯出。備份裡有你的私人教材，不要公開分享。</p>
      </section>
      <section>
        <h2>匯入備份、教材或歌曲</h2>
        <p className="muted small">匯入只會增加或更新，不會清空歌庫。確認前會先讓你看內容。</p>
        <ImportPanel />
      </section>
      <section>
        <h2>還原點</h2>
        {!snaps.length ? <p className="muted small">匯入、合併或刪除歌曲之前，會自動留一份在這裡，最多 5 份。</p> : (
          <ul className="plain-list">{snaps.map((x) => (
            <li key={x.id}><span>{when(x.at)}<br /><small className="muted">{x.reason}，{x.data.tracks.length} 首歌、{x.data.materials.length} 份教材</small></span>
              <button className="btn small-btn" onClick={async () => { if (await confirmAsk('還原歌庫', `歌曲、教材、收藏和進度會回到 ${when(x.at)} 的樣子。現在的狀態也會先存成還原點。`, '還原')) await attempt(() => restoreSnapshot(x.id), '歌庫已還原'); }}>還原</button></li>
          ))}</ul>
        )}
      </section>
      <section>
        <h2>音訊與空間</h2>
        {usage && usage.quota > 0 && <p className="small">目前用了 {formatBytes(usage.used)}，瀏覽器大約允許 {formatBytes(usage.quota)}。</p>}
        {!audios.length ? <p className="muted small">還沒有匯入音訊。空間不足或久沒開啟時，瀏覽器可能會清掉音訊，請保留原檔。</p> : (
          <ul className="plain-list">{audios.map((a) => <li key={a.songId}><span>{lib.tracks[a.songId]?.displayTitle ?? a.songId}<br /><small className="muted">{a.name}，{formatBytes(a.size)}</small></span>
            <button className="btn small-btn danger-text" onClick={async () => { if (await confirmAsk('刪除音訊', '只刪除音訊檔，教材和時間碼會保留。', '刪除音訊', true)) await attempt(() => deleteAudio(a.songId), '音訊已刪除'); }}>刪除</button></li>)}</ul>
        )}
        {kept === false && <button className="btn" onClick={async () => { const ok = await navigator.storage.persist(); setKept(ok); toast(ok ? '瀏覽器會盡量保留這些資料' : '瀏覽器沒有同意，請定期匯出備份', !ok); }}>請瀏覽器保留資料</button>}
        {kept && <p className="muted small">瀏覽器已同意保留資料。</p>}
      </section>
      <section>
        <h2>外觀</h2>
        <div className="chips">{([['auto', '跟著系統'], ['light', '淺色'], ['dark', '深色']] as const).map(([k, l]) => <button key={k} className={s.theme === k ? 'chip on' : 'chip'} aria-pressed={s.theme === k} onClick={() => setSettings({ theme: k })}>{l}</button>)}</div>
      </section>
      {Object.keys(lib.playlists).length > 0 && (
        <section><h2>Spotify 歌單</h2>
          <ul className="plain-list">{Object.values(lib.playlists).map((p) => <li key={p.id}><span>{p.name}</span><button className="btn small-btn danger-text" onClick={async () => { if (await confirmAsk('移除歌單連結', `首頁不再顯示「${p.name}」。Spotify 上的歌單不受影響。`, '移除')) await attempt(() => commit([{ s: 'playlists', del: p.id }]), '已移除'); }}>移除</button></li>)}</ul></section>
      )}
      <details><summary>首批歌曲的資料來源</summary><p className="muted small">{CATALOG_NOTE}</p></details>
    </main>
  );
}
