import { useSyncExternalStore } from 'react';
import { validRange } from '../domain/timing';
import type { LoopSetting } from '../domain/types';
import { createYouTube, type YtEngine } from './youtube';

export interface PlayerState {
  songId: string | null;
  ready: boolean;
  playing: boolean;
  time: number;
  duration: number;
  rate: number;
  loop: LoopSetting;
  error: string | null;
  /** 這個瀏覽器變速時能不能維持音高 */
  pitchOk: boolean;
}
const OFF: LoopSetting = { mode: 'off', a: null, b: null };
const idle: PlayerState = { songId: null, ready: false, playing: false, time: 0, duration: 0, rate: 1, loop: OFF, error: null, pitchOk: true };

let st = idle;
let audio: HTMLAudioElement | null = null;
let url = '';
let raf = 0;
let resumeAt = 0;
let previewEnd: number | null = null;
let yt: YtEngine | null = null;
let startHint = 0;
const listeners = new Set<() => void>();
const set = (p: Partial<PlayerState>) => { st = { ...st, ...p }; listeners.forEach((l) => l()); };

export const getPlayer = (): PlayerState => st;
export const usePlayer = (): PlayerState =>
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getPlayer);

const ranged = (): [number, number] | null => {
  const { mode, a, b } = st.loop;
  return mode !== 'off' && mode !== 'song' && validRange(a, b, st.duration) === null ? [a!, b!] : null;
};

/** 目前的播放來源：本機音訊或 YouTube，時間一律以它回報的位置為準 */
const now = (): number => (yt ? yt.time() : audio?.currentTime ?? 0);
const moving = (): boolean => (yt ? yt.playing() : !!audio && !audio.paused);
const jump = (t: number): void => { if (yt) yt.seek(t); else if (audio) audio.currentTime = t; };
const halt = (): void => { if (yt) yt.pause(); else audio?.pause(); };

function tick(): void {
  if (!yt && (!audio || audio.seeking)) return;
  const t = now();
  if (moving()) {
    if (previewEnd !== null) {
      if (t >= previewEnd) { previewEnd = null; halt(); }
    } else {
      const r = ranged();
      if (r && t >= r[1]) { jump(r[0]); set({ time: r[0] }); return; }
    }
  }
  if (yt && yt.duration() && yt.duration() !== st.duration) set({ duration: yt.duration() });
  if (t !== st.time) set({ time: t });
}
function frame(): void {
  tick();
  raf = moving() ? requestAnimationFrame(frame) : 0;
}
function onPlay(): void {
  clearTimeout(startHint);
  set({ playing: true, error: null });
  if (!raf) raf = requestAnimationFrame(frame);
}
function onEnded(): void {
  const r = ranged();
  if (previewEnd === null && (r || st.loop.mode === 'song')) { jump(r ? r[0] : 0); void play(); }
  else { previewEnd = null; set({ playing: false }); }
}

function element(): HTMLAudioElement {
  if (audio) return audio;
  const a = new Audio();
  a.preload = 'auto';
  a.addEventListener('loadedmetadata', () => {
    set({ duration: a.duration, ready: true });
    if (resumeAt > 0 && resumeAt < a.duration) a.currentTime = resumeAt;
    set({ time: a.currentTime });
  });
  a.addEventListener('durationchange', () => { if (Number.isFinite(a.duration)) set({ duration: a.duration }); });
  // 耳機、鎖定畫面或來電也會觸發，所以狀態跟著事件走
  a.addEventListener('play', onPlay);
  a.addEventListener('pause', () => set({ playing: false, time: a.currentTime }));
  a.addEventListener('timeupdate', tick);
  a.addEventListener('seeked', () => set({ time: a.currentTime }));
  a.addEventListener('ended', onEnded);
  a.addEventListener('error', () => {
    if (a.getAttribute('src')) set({ ready: false, playing: false, error: '這個瀏覽器無法播放這個檔案。可以改用 MP3 或 M4A 再試一次。' });
  });
  audio = a;
  return a;
}

export function load(songId: string, blob: Blob, saved: { pos?: number; rate?: number; loop?: LoopSetting }): void {
  unload();
  const a = element();
  resumeAt = saved.pos ?? 0;
  url = URL.createObjectURL(blob);
  st = { ...idle, songId, rate: saved.rate ?? 1, loop: saved.loop ?? OFF, pitchOk: 'preservesPitch' in a || 'webkitPreservesPitch' in a };
  a.src = url;
  a.load();
  setRate(st.rate);
}

export function loadYouTube(songId: string, host: HTMLElement, videoId: string, saved: { pos?: number; rate?: number; loop?: LoopSetting }): void {
  unload();
  st = { ...idle, songId, rate: saved.rate ?? 1, loop: saved.loop ?? OFF };
  const e = createYouTube(host, videoId, {
    ready: () => {
      set({ ready: true, duration: e.duration() });
      if (saved.pos && !moving()) { e.seek(saved.pos); set({ time: saved.pos }); }
    },
    play: onPlay,
    pause: () => set({ playing: false, time: e.time() }),
    ended: onEnded,
    error: (error) => { clearTimeout(startHint); set({ playing: false, error }); },
  });
  yt = e;
  e.rate(st.rate);
  set({});
}

export function unload(): void {
  previewEnd = null;
  clearTimeout(startHint);
  yt?.destroy();
  yt = null;
  if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
  if (url) URL.revokeObjectURL(url);
  url = '';
  cancelAnimationFrame(raf);
  raf = 0;
  set(idle);
}

export async function play(): Promise<void> {
  // iOS 可能要等使用者按播放才載入檔案，所以還沒 ready 也直接呼叫 play()
  if (!yt && (!audio || !url)) return;
  const r = previewEnd === null ? ranged() : null;
  if (r && (now() < r[0] || now() >= r[1])) jump(r[0]);
  if (yt) {
    yt.play();
    clearTimeout(startHint);
    // 有些手機規定第一次要直接點影片本身
    startHint = window.setTimeout(() => { if (yt && !yt.playing()) set({ error: '如果還沒開始，請先點一下影片裡的播放鍵。' }); }, 3000);
    return;
  }
  if (!audio) return;
  try {
    await audio.play();
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'AbortError') return;
    set({ playing: false, error: name === 'NotAllowedError' ? '瀏覽器擋下了播放，請再按一次播放。' : '沒辦法播放這個檔案。' });
  }
}
export const pause = (): void => { previewEnd = null; clearTimeout(startHint); halt(); };
export const toggle = (): void => { if (st.playing) pause(); else void play(); };
export function seek(t: number): void {
  if (!st.ready) return;
  previewEnd = null;
  // YouTube 開始播之前可能還不知道總長度
  const to = Math.max(0, st.duration ? Math.min(t, st.duration) : t);
  jump(to);
  set({ time: to });
}
export function setRate(rate: number): void {
  if (yt) yt.rate(rate);
  else if (audio) {
    audio.preservesPitch = true;
    (audio as unknown as { webkitPreservesPitch: boolean }).webkitPreservesPitch = true;
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
  }
  set({ rate });
}
/** 無效範圍不會啟用，回傳原因 */
export function setLoop(loop: LoopSetting): string | null {
  if (loop.mode !== 'off' && loop.mode !== 'song') {
    const bad = validRange(loop.a, loop.b, st.duration);
    if (bad) return bad;
  }
  set({ loop });
  return null;
}
/** 只播一句，不受循環設定影響 */
export function preview(a: number, b: number): void {
  seek(a);
  previewEnd = b;
  void play();
}
