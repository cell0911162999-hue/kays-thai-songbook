// 只用 YouTube 官方的 IFrame Player API。影片在 YouTube 的播放器裡播，網站不下載也不擷取音訊。
interface YTPlayer {
  playVideo(): void; pauseVideo(): void; seekTo(s: number, ahead: boolean): void; setPlaybackRate(r: number): void;
  getCurrentTime(): number; getDuration(): number; destroy(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, o: { events: { onReady(): void; onStateChange(e: { data: number }): void; onError(e: { data: number }): void } }) => YTPlayer;
}
declare global { interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void } }

let api: Promise<YTNamespace> | null = null;
function loadApi(): Promise<YTNamespace> {
  return (api ??= new Promise<YTNamespace>((ok, no) => {
    if (window.YT?.Player) return ok(window.YT);
    const s = document.createElement('script');
    const fail = () => { clearTimeout(t); s.remove(); api = null; no(new Error('連不到 YouTube。請檢查網路，再重新整理。')); };
    const t = setTimeout(fail, 15000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(t); ok(window.YT!); };
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = fail;
    document.head.append(s);
  }));
}

const ERRORS: Record<number, string> = {
  2: '這個影片連結不正確，請換一支。', 5: 'YouTube 播放器出錯，請重新整理。', 100: '這支影片已移除或設為私人，請換一支。',
  101: '這支影片不允許在其他網站播放，請換一支。', 150: '這支影片不允許在其他網站播放，請換一支。',
  153: 'YouTube 不接受從這個頁面播放。請用 http://localhost 的網址開啟歌庫，不要直接開 HTML 檔。',
};

export interface YtEngine {
  time(): number; playing(): boolean; duration(): number;
  play(): void; pause(): void; seek(t: number): void; rate(r: number): void; destroy(): void;
}

export function createYouTube(host: HTMLElement, id: string, on: { ready(): void; play(): void; pause(): void; ended(): void; error(m: string): void }): YtEngine {
  let p: YTPlayer | null = null;
  let dead = false;
  let state = -1;
  // YouTube 大約每 0.25 秒才回報一次位置，中間用經過的時間推算
  let raw = 0;
  let base = 0;
  let at = performance.now();
  let speed = 1;
  /** 還沒開始播就 seekTo 會讓影片自己播起來，所以先記著，按播放時才跳 */
  let pending: number | null = null;
  /** 剛跳過去時，回報的還是舊位置 */
  let settling: { to: number; until: number } | null = null;

  const frame = document.createElement('iframe');
  const q = new URLSearchParams({ enablejsapi: '1', playsinline: '1', rel: '0', ...(location.origin.startsWith('http') && { origin: location.origin }) });
  frame.src = `https://www.youtube.com/embed/${id}?${q}`;
  frame.title = 'YouTube 影片';
  frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  // 整站不送 referrer，但 YouTube 內嵌播放器需要知道來源網站，只送網域
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  host.replaceChildren(frame);

  const moving = () => state === 1 || state === 3;
  const time = () => {
    if (pending !== null) return pending;
    if (!p) return 0;
    const now = performance.now();
    const v = p.getCurrentTime() || 0;
    if (settling) {
      if (Math.abs(v - settling.to) < 1 || now > settling.until) settling = null;
      else return state === 1 ? base + Math.min(0.5, ((now - at) / 1000) * speed) : base;
    }
    if (v !== raw) { raw = v; base = v; at = now; }
    return state === 1 ? base + Math.min(0.5, ((now - at) / 1000) * speed) : base;
  };
  const jump = (t: number) => {
    base = t;
    at = performance.now();
    settling = { to: t, until: at + 1500 };
    p!.seekTo(t, true);
  };

  loadApi().then((YT) => {
    if (dead) return;
    const made = new YT.Player(frame, { events: {
      onReady: () => { if (!dead) { p = made; p.setPlaybackRate(speed); on.ready(); } },
      onStateChange: ({ data }) => {
        if (dead) return;
        base = time();
        at = performance.now();
        const was = moving();
        state = data;
        if (data === 1 && pending !== null) { const t = pending; pending = null; jump(t); }
        if (data === 1 || (data === 3 && was)) on.play();
        else if (data === 2) on.pause();
        else if (data === 0) on.ended();
      },
      onError: ({ data }) => { if (!dead) on.error(ERRORS[data] ?? `YouTube 播放失敗（代碼 ${data}），請換一支影片。`); },
    } });
  }).catch((e: Error) => { if (!dead) on.error(e.message); });

  return {
    time, playing: moving, duration: () => p?.getDuration() || 0,
    play: () => p?.playVideo(),
    pause: () => p?.pauseVideo(),
    seek: (t) => { if (p && (moving() || state === 2)) jump(t); else pending = t; },
    rate: (r) => { base = time(); at = performance.now(); speed = r; p?.setPlaybackRate(r); },
    destroy: () => { dead = true; try { p?.destroy(); } catch { /* iframe 可能已移除 */ } frame.remove(); },
  };
}
