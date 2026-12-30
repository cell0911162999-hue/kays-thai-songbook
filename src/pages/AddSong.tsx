import { useState } from 'react';
import { deriveGroup, splitArtists } from '../domain/catalog';
import { alternateHint } from '../domain/io';
import { fetchOEmbed, parseSpotify, trackUrl } from '../domain/spotify';
import { safeUrl, uuid } from '../domain/text';
import type { Track } from '../domain/types';
import { ImportPanel } from '../components/ImportPanel';
import { attempt, href, Icon, Link, nav, toast } from '../components/ui';
import { commit, getState, putTrack } from '../store/library';

const blank = (p: Partial<Track>): Track => ({
  id: `custom:${uuid()}`, source: 'custom', kind: 'song', title: '歌名待確認', displayTitle: '歌名待確認', romanTitle: '', artist: '', artists: [],
  artistGroup: '歌手待確認', album: '', url: '', matchStatus: '', alternateReleases: [], pending: true, addedAt: Date.now(), user: {}, ...p,
});

export function AddSong() {
  const [tab, setTab] = useState<'link' | 'file' | 'manual'>('link');
  return (
    <main className="page">
      <header className="bar"><Link className="icon-btn" to={href()} aria-label="回歌庫"><Icon name="back" /></Link><span /></header>
      <h1>新增歌曲</h1>
      <div className="tabs" role="tablist">
        {([['link', '貼連結'], ['file', '匯入資料'], ['manual', '手動新增']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'tab on' : 'tab'} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'link' ? <ByLink /> : tab === 'file' ? (
        <><p className="muted small">可以匯入 CSV 或 JSON，欄位是 spotifyTrackId、title、artist、spotifyUrl。用歌單截圖請 AI 整理出來的 JSON 也可以。</p><ImportPanel onDone={() => nav(href())} /></>
      ) : <Manual />}
    </main>
  );
}

function ByLink() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ t: Track; known: boolean; hint?: string } | null>(null);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [list, setList] = useState<{ id: string; url: string } | null>(null);

  const go = async () => {
    const l = parseSpotify(text);
    const tracks = Object.values(getState().tracks);
    if (l.kind === 'none') return toast('看不到 Spotify 連結。請在 Spotify 按「分享」，再選「複製連結」。', true);
    if (l.kind === 'playlist') { setTitle(getState().playlists[l.url]?.name ?? ''); setList({ id: l.url, url: l.url }); return; }
    const open = (id: string) => { toast('這首已經在歌庫裡'); nav(href('song', id)); };
    if (l.kind === 'track' && getState().tracks[`spotify:${l.id}`]) return open(`spotify:${l.id}`);
    const samePending = l.kind === 'short' && tracks.find((t) => t.url === l.url);
    if (samePending) return open(samePending.id);
    setBusy(true);
    const meta = await fetchOEmbed(l.url);
    setBusy(false);
    const sid = l.kind === 'track' ? l.id : meta?.id;
    if (sid && getState().tracks[`spotify:${sid}`]) return open(`spotify:${sid}`);
    setTitle(meta?.title ?? '');
    setArtist('');
    setDraft({
      known: !!meta, hint: alternateHint(sid, tracks),
      t: blank(sid ? { id: `spotify:${sid}`, source: 'spotify', spotifyTrackId: sid, url: trackUrl(sid) } : { url: l.url }),
    });
  };
  const save = async () => {
    const s = getState();
    const artists = splitArtists(artist);
    const name = title.trim();
    const t: Track = {
      ...draft!.t, ...(name && { title: name, displayTitle: name }), artist: artist.trim(), artists,
      artistGroup: deriveGroup(artists, Object.values(s.tracks), Object.values(s.artists)), pending: !name || !artists.length || undefined,
    };
    if (await attempt(() => putTrack(t), t.pending ? '已存下連結，資料待確認' : '歌曲已加入')) nav(href('song', t.id), true);
  };

  if (list) return (
    <div>
      <p>這是一份歌單。網站不會讀取歌單內容，但可以把它放在首頁，方便用 Spotify 開啟。</p>
      <label className="field">歌單名稱<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <div className="row end"><button className="btn" onClick={() => setList(null)}>取消</button><button className="btn primary" onClick={async () => { if (await attempt(() => commit([{ s: 'playlists', put: { ...list, name: title.trim() || '未命名歌單' } }]), '歌單已儲存')) nav(href()); }}>儲存歌單</button></div>
    </div>
  );
  if (draft) return (
    <div>
      {draft.hint && <p className="notice">{draft.hint}。確定要分開存的話再加入。</p>}
      <p className={draft.known ? 'muted' : 'notice'}>{draft.known ? '歌名是從 Spotify 取得的。Spotify 不提供歌手，請自己補上，或先留空。' : '現在拿不到這首歌的資料。可以自己填，或先存連結，之後再補。'}</p>
      <label className="field">歌名<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="中文、英文、拼音都可以" /></label>
      <label className="field">歌手，多位用頓號分開<input value={artist} onChange={(e) => setArtist(e.target.value)} list="known-artists" /><KnownArtists /></label>
      <div className="row end"><button className="btn" onClick={() => setDraft(null)}>取消</button><button className="btn primary" onClick={save}>{title.trim() && artist.trim() ? '加入歌庫' : '先存起來'}</button></div>
    </div>
  );
  return (
    <div>
      <label className="field">Spotify 分享連結<textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="https://open.spotify.com/track/…" /></label>
      <p className="muted small">歌曲、歌單和 spotify.link 短網址都可以。歌曲 ID 會拿去跟 Spotify 查歌名。</p>
      <div className="row end"><button className="btn primary" disabled={!text.trim() || busy} onClick={go}>{busy ? '正在查歌名…' : '下一步'}</button></div>
    </div>
  );
}

const KnownArtists = () => <datalist id="known-artists">{[...new Set(Object.values(getState().tracks).flatMap((t) => t.artists))].map((a) => <option key={a} value={a} />)}</datalist>;

function Manual() {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [link, setLink] = useState('');
  const [medley, setMedley] = useState(false);
  const save = async () => {
    const s = getState();
    const sp = parseSpotify(link);
    if (sp.kind === 'track' && !medley && s.tracks[`spotify:${sp.id}`]) { toast('這個連結的歌已經在歌庫裡'); return nav(href('song', `spotify:${sp.id}`)); }
    const url = link.trim() ? safeUrl(sp.kind === 'none' ? link : sp.url) : '';
    if (link.trim() && !url) return toast('連結要以 https:// 開頭。', true);
    const artists = splitArtists(artist);
    const name = title.trim();
    const t = blank({
      title: name, displayTitle: name, artist: artist.trim(), artists, url, kind: medley ? 'medley' : 'song', pending: !artists.length || undefined,
      artistGroup: deriveGroup(artists, Object.values(s.tracks), Object.values(s.artists)),
      ...(sp.kind === 'track' && !medley && { id: `spotify:${sp.id}`, source: 'spotify' as const, spotifyTrackId: sp.id, url: trackUrl(sp.id) }),
    });
    if (await attempt(() => putTrack(t), '歌曲已加入')) nav(href('song', t.id), true);
  };
  return (
    <div>
      <label className="field">名稱<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="中文、英文、拼音都可以" /></label>
      <label className="field">歌手（可之後補）<input value={artist} onChange={(e) => setArtist(e.target.value)} list="known-artists" /><KnownArtists /></label>
      <label className="field">播放連結（可之後補）<input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /></label>
      <label className="check"><input type="checkbox" checked={medley} onChange={(e) => setMedley(e.target.checked)} />這是自訂組曲</label>
      <div className="row end"><button className="btn primary" disabled={!title.trim()} onClick={save}>加入歌庫</button></div>
    </div>
  );
}
