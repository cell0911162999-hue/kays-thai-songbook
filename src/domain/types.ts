export interface AlternateRelease { spotifyTrackId: string; album: string; spotifyUrl: string }

/** 使用者自己加的資料，和官方 metadata 分開存。 */
export interface TrackUser {
  nickname?: string;
  note?: string;
  group?: string;
  favorite?: boolean;
  later?: boolean;
  versionConfirmed?: boolean;
  /** 選了另一個發行版本時，外部連結改開這個 track ID */
  preferredReleaseId?: string;
  youtubeId?: string;
  /** YouTube 和音訊檔都有時，用哪個跟唱 */
  playSource?: 'youtube' | 'audio';
}

export interface Track {
  id: string;
  source: 'spotify' | 'custom';
  kind: 'song' | 'medley';
  spotifyTrackId?: string;
  title: string;
  displayTitle: string;
  romanTitle: string;
  artist: string;
  artists: string[];
  artistGroup: string;
  album: string;
  url: string;
  matchStatus: string;
  alternateReleases: AlternateRelease[];
  relatedMaterialId?: string;
  learningNote?: string;
  playlistOrder?: number;
  /** 還沒拿到完整歌名／歌手 */
  pending?: boolean;
  addedAt: number;
  user: TrackUser;
}

export interface ArtistMeta { id: string; displayName: string; aliases: string[] }

export interface Chunk {
  thai: string;
  roman: string;
  zh: string;
  color: number;
  romanLegacy?: string;
  romanNeedsReview?: boolean;
  note?: string;
}

interface LineBase {
  id: string;
  start: number | null;
  end: number | null;
  translation?: string;
  note?: string;
  needsReview?: boolean;
}
export interface ChunkLine extends LineBase { type: 'chunks'; chunks: Chunk[] }
export interface PlainLine extends LineBase { type: 'plain'; text: string }
export type Line = ChunkLine | PlainLine;

export interface Section { id: string; title: string; label?: string; repeatOf?: string[]; lines: Line[] }

/** at 是和弦落在這句的第幾個字元前面 */
export interface ChordAt { at: number; chord: string }
export type ChartRow =
  | { kind: 'line'; lineId: string; text: string; chords: ChordAt[] }
  | { kind: 'text'; text: string; chords: ChordAt[] }
  | { kind: 'bars'; text: string }
  | { kind: 'tab'; lines: string[] }
  | { kind: 'note'; text: string };
export interface ChartSection { id: string; title: string; rows: ChartRow[] }
/** 吉他譜有自己的段落順序，歌詞只引用教材的行，教材改了會跟著變 */
export interface Chart { name?: string; /** 和弦 → 六弦到一弦的指法，例如 x32010 */ shapes?: Record<string, string>; key?: string; capo?: number; tempo?: number; time?: string; shift?: number; sections: ChartSection[] }

export type StoredStatus = 'partial' | 'draft' | 'reviewed';
export type Status = 'none' | StoredStatus | 'timed';

export interface Material {
  schemaVersion: 2;
  songId: string;
  materialId: string;
  status: StoredStatus;
  sourceNote: string;
  notes?: string;
  lyricsNeedsReview?: boolean;
  /** 舊稿的其他欄位原樣保留 */
  legacy?: Record<string, unknown>;
  /** 目前行內的 start／end 是哪個錄音的（audio 或 yt:影片ID） */
  timeSource?: string;
  /** 其他錄音的時間碼 */
  otherTimes?: Record<string, Record<string, { start: number | null; end: number | null }>>;
  sections: Section[];
  /** 同一首歌可以有好幾份譜（簡易版、原版），chartOn 是目前看的那份 */
  charts?: Chart[];
  chartOn?: number;
  /** 早期只存一份譜的欄位，只讀不寫 */
  chart?: Chart;
  updatedAt: number;
}

export interface MaterialVersion { id: string; songId: string; savedAt: number; reason: string; material: Material }

export interface Favorite {
  id: string; songId: string; lineId: string;
  thai: string; roman: string; zh: string; color: number; note?: string; addedAt: number;
}

export type LoopMode = 'off' | 'song' | 'line' | 'section' | 'ab';
export interface LoopSetting { mode: LoopMode; a: number | null; b: number | null; targetId?: string }

export interface Progress {
  songId: string;
  at: number;
  lineId?: string;
  audioPos?: number;
  rate?: number;
  loop?: LoopSetting;
  /** 位置與循環屬於哪個錄音 */
  source?: string;
}

export interface Playlist { id: string; name: string; url: string }
export interface AudioMeta { songId: string; name: string; type: string; size: number; duration?: number }
export interface MetaRow { key: string; value: unknown }

export interface Backup {
  app: 'kays-thai-songbook';
  type: 'backup';
  schemaVersion: 1;
  exportedAt: string;
  tracks: Track[];
  artists: ArtistMeta[];
  materials: Material[];
  favorites: Favorite[];
  progress: Progress[];
  playlists: Playlist[];
  settings?: Record<string, unknown>;
}
export interface Snapshot { id: string; at: number; reason: string; data: Backup }
