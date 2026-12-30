import { officialUrl, versionPending } from '../domain/catalog';
import { STATUS_LABEL, statusOf } from '../domain/material';
import type { Status, Track } from '../domain/types';
import { updateUser, useLibrary } from '../store/library';
import { attempt, href, Link, Star } from './ui';

export const StatusTag = ({ s }: { s: Status }) => <span className={`status ${s}`}>{STATUS_LABEL[s]}</span>;

export function FavSong({ t }: { t: Track }) {
  const on = !!t.user.favorite;
  return (
    <button className="icon-btn" aria-pressed={on} aria-label={on ? `取消收藏 ${t.displayTitle}` : `收藏 ${t.displayTitle}`}
      onClick={() => attempt(() => updateUser(t.id, { favorite: !on || undefined }))}><Star on={on} /></button>
  );
}

export function SongRow({ t, showArtist }: { t: Track; showArtist?: boolean }) {
  const lib = useLibrary();
  const s = statusOf(lib.materials[t.id]);
  const others = t.artists.slice(1);
  return (
    <li className="song-row">
      <Link to={href('song', t.id)} className="song-link">
        <span className="song-title">{t.displayTitle}</span>
        {(t.user.nickname || t.romanTitle) && <span className="song-roman">{[t.user.nickname, t.romanTitle].filter(Boolean).join('，')}</span>}
        <span className="song-meta">
          {showArtist ? t.artist || '歌手待確認' : others.length > 0 && `與 ${others.join('、')} 合唱`}
          {t.album && t.album !== t.title && t.album !== t.displayTitle && <span>專輯：{t.album}</span>}
          {versionPending(t) && <span>版本待核對</span>}
          {t.pending && <span className="warn">資料待確認</span>}
        </span>
        <StatusTag s={s} />
      </Link>
      <FavSong t={t} />
    </li>
  );
}

export const linkLabel = (t: Track): string => (officialUrl(t).includes('spotify.') ? '在 Spotify 聽歌' : '開啟播放連結');
