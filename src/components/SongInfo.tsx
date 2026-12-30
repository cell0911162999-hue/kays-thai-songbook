import { useState } from 'react';
import { deriveGroup, groupOf, splitArtists } from '../domain/catalog';
import { allLines } from '../domain/material';
import { parseSpotify, trackUrl } from '../domain/spotify';
import { safeUrl } from '../domain/text';
import type { Track } from '../domain/types';
import { deleteTrack, mergeInto, putTrack, updateUser, useLibrary } from '../store/library';
import { attempt, confirmAsk, href, nav, Sheet, toast } from './ui';

export function SongInfo({ track: t, onClose }: { track: Track; onClose: () => void }) {
  const lib = useLibrary();
  const [nickname, setNickname] = useState(t.user.nickname ?? '');
  const [group, setGroup] = useState(groupOf(t));
  const [note, setNote] = useState(t.user.note ?? '');
  const editable = t.source === 'custom' || !!t.pending;
  const [title, setTitle] = useState(t.title === '歌名待確認' ? '' : t.title);
  const [artist, setArtist] = useState(t.artist);
  const [link, setLink] = useState(t.source === 'custom' ? t.url : '');
  const groups = [...new Set(Object.values(lib.tracks).map(groupOf))].sort((a, b) => a.localeCompare(b, 'en'));

  const save = async () => {
    let next: Track = { ...t };
    if (editable) {
      const artists = splitArtists(artist);
      next = { ...next, title: title.trim() || '歌名待確認', displayTitle: title.trim() || '歌名待確認', artist: artist.trim(), artists };
      next.pending = !title.trim() || !artists.length || undefined;
      if (artist.trim() !== t.artist) next.artistGroup = deriveGroup(artists, Object.values(lib.tracks).filter((x) => x.id !== t.id), Object.values(lib.artists));
    }
    const chosen = group.trim();
    next.user = { ...t.user, nickname: nickname.trim() || undefined, note: note.trim() || undefined, group: chosen !== groupOf(t) ? (chosen && chosen !== next.artistGroup ? chosen : undefined) : t.user.group };

    const sp = t.source === 'custom' ? parseSpotify(link) : { kind: 'none' as const };
    if (sp.kind === 'track' && t.kind === 'song') {
      const id = `spotify:${sp.id}`;
      const exist = lib.tracks[id];
      const n = allLines(lib.materials[t.id]).length;
      const body = exist
        ? `這個連結就是歌庫裡的「${exist.displayTitle}」。「${t.displayTitle}」會併過去，${n ? `${n} 句教材接在它現有的 ${allLines(lib.materials[id]).length} 句後面，` : ''}收藏和筆記都保留。`
        : '這首歌會改用官方曲目 ID，教材、收藏和筆記都跟著過去。';
      if (!await confirmAsk(exist ? '合併兩筆歌曲' : '連結官方曲目', body, exist ? '合併' : '連結')) return;
      const target: Track = { ...next, id, source: 'spotify', spotifyTrackId: sp.id, url: trackUrl(sp.id) };
      if (await attempt(async () => { await putTrack(next); await mergeInto(t.id, exist ?? target); }, exist ? '已合併' : '已連結')) { onClose(); nav(href('song', id), true); }
      return;
    }
    if (t.source === 'custom') {
      const url = link.trim() ? (sp.kind === 'short' ? sp.url : sp.kind === 'track' ? sp.url : safeUrl(link)) : '';
      if (link.trim() && !url) return toast('連結要以 https:// 開頭。', true);
      next.url = url;
    }
    if (await attempt(() => putTrack(next), '歌曲資料已更新')) onClose();
  };
  const remove = async () => {
    const parts = [allLines(lib.materials[t.id]).length && `${allLines(lib.materials[t.id]).length} 句教材`, Object.values(lib.favorites).filter((f) => f.songId === t.id).length && `${Object.values(lib.favorites).filter((f) => f.songId === t.id).length} 個收藏語塊`, lib.audioMeta[t.id] && '音訊檔'].filter(Boolean);
    if (!await confirmAsk('刪除歌曲', `「${t.displayTitle}」會從歌庫刪除${parts.length ? `，連同${parts.join('、')}` : ''}。刪除前會留一個還原點，在設定裡可以救回（音訊除外）。`, '刪除歌曲', true)) return;
    if (await attempt(() => deleteTrack(t.id), '歌曲已刪除')) { onClose(); nav(href(), true); }
  };

  return (
    <Sheet title="歌曲資料" onClose={onClose}>
      {editable ? (
        <>
          <label className="field">歌名<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="field">歌手，多位用頓號分開<input value={artist} onChange={(e) => setArtist(e.target.value)} /></label>
        </>
      ) : <p className="small">{t.title}<br />{t.artist}<br /><span className="muted">Spotify ID：{t.spotifyTrackId}</span></p>}
      {t.source === 'custom' && <label className="field">播放連結<input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /></label>}
      <label className="field">我的中文暱稱<input value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="用中文也能搜到這首歌" /></label>
      <label className="field">歌手分類<input value={group} onChange={(e) => setGroup(e.target.value)} list="groups" /><datalist id="groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></label>
      <label className="field">筆記<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {t.user.versionConfirmed && <button className="link-btn" onClick={() => attempt(() => updateUser(t.id, { versionConfirmed: undefined }), '已改回待核對')}>把版本改回待核對</button>}
      <div className="row end"><button className="btn danger-text" onClick={remove}>刪除歌曲</button><button className="btn primary" onClick={save}>更新資料</button></div>
    </Sheet>
  );
}
