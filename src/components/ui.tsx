import { useEffect, useRef, useSyncExternalStore, type AnchorHTMLAttributes, type ReactNode } from 'react';

// ── 路由（hash） ─────────────────────────────────────
export const href = (...parts: string[]): string => `#/${parts.map(encodeURIComponent).join('/')}`;
const subscribe = (l: () => void) => { addEventListener('hashchange', l); return () => removeEventListener('hashchange', l); };
export function useRoute(): string[] {
  const h = useSyncExternalStore(subscribe, () => location.hash);
  return h.replace(/^#\/?/, '').split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
}
let toTop = false;
export function nav(to: string, replace = false): void {
  toTop = true;
  if (replace) location.replace(to);
  else location.hash = to;
}
/** 點連結進新頁回到頂端；瀏覽器上一頁則保留原捲動位置 */
export function useScrollReset(key: string): void {
  useEffect(() => { if (toTop) scrollTo(0, 0); toTop = false; }, [key]);
}
export function Link({ to, onClick, ...p }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={to} onClick={(e) => { toTop = true; onClick?.(e); }} {...p} />;
}
export function Ext({ url, children, className }: { url: string; children: ReactNode; className?: string }) {
  return <a className={className} href={url} target="_blank" rel="noopener noreferrer">{children}</a>;
}

// ── 圖示 ─────────────────────────────────────────────
const PATHS = {
  back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5', close: 'M6 6l12 12M18 6L6 18',
  up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', next: 'M9 5l7 7-7 7', out: 'M8 16L18 6M9 6h9v9', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  loop: 'M4 11V9a3 3 0 013-3h12M16 3l3 3-3 3M20 13v2a3 3 0 01-3 3H5M8 21l-3-3 3-3', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  music: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM19 16a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z', edit: 'M4 20l1-4L16 5l3 3L8 19z',
} as const;
export function Icon({ name, size = 22 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
export function Star({ on, size = 22 }: { on: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={on ? 'star on' : 'star'} strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z" />
    </svg>
  );
}

// ── 對話框 ───────────────────────────────────────────
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="sheet-body">
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="關閉"><Icon name="close" /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

// ── 提示與確認 ───────────────────────────────────────
interface Ask { title: string; body: string; ok: string; danger?: boolean; done: (v: boolean) => void }
let ui: { toast: { text: string; bad: boolean; n: number } | null; ask: Ask | null } = { toast: null, ask: null };
const ls = new Set<() => void>();
const setUi = (p: Partial<typeof ui>) => { ui = { ...ui, ...p }; ls.forEach((l) => l()); };
let timer = 0;
export function toast(text: string, bad = false): void {
  setUi({ toast: { text, bad, n: Date.now() } });
  clearTimeout(timer);
  timer = window.setTimeout(() => setUi({ toast: null }), bad ? 7000 : 3000);
}
export const confirmAsk = (title: string, body: string, ok: string, danger = false): Promise<boolean> =>
  new Promise((r) => setUi({ ask: { title, body, ok, danger, done: (v) => { setUi({ ask: null }); r(v); } } }));

/** 寫入成功才顯示成功訊息，失敗就說明原因 */
export async function attempt(fn: () => Promise<unknown>, ok?: string): Promise<boolean> {
  try {
    await fn();
    if (ok) toast(ok);
    return true;
  } catch (e) {
    const quota = e instanceof DOMException && e.name === 'QuotaExceededError';
    toast(quota ? '瀏覽器空間不夠，沒有存進去。可到設定刪除不用的音訊。' : `沒有完成：${e instanceof Error ? e.message : '寫入失敗'}`, true);
    return false;
  }
}

export function Overlays() {
  const s = useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => ui);
  return (
    <>
      {s.ask && (
        <Sheet title={s.ask.title} onClose={() => s.ask!.done(false)}>
          <p className="pre">{s.ask.body}</p>
          <div className="row end">
            <button className="btn" onClick={() => s.ask!.done(false)}>取消</button>
            <button className={s.ask.danger ? 'btn danger' : 'btn primary'} onClick={() => s.ask!.done(true)}>{s.ask.ok}</button>
          </div>
        </Sheet>
      )}
      <div className="toast-wrap" role="status">{s.toast && <div key={s.toast.n} className={s.toast.bad ? 'toast bad' : 'toast'}>{s.toast.text}</div>}</div>
    </>
  );
}

// ── 其他小工具 ───────────────────────────────────────
export function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return <button className={on ? 'chip on' : 'chip'} aria-pressed={on} onClick={() => onChange(!on)}>{children}</button>;
}

export function download(name: string, data: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** navigator.clipboard 只在 https／localhost 可用，手機連區網測試時改用舊方法 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}

export function FileButton({ accept, onFile, children, className = 'btn' }: { accept: string; onFile: (f: File) => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={className} onClick={() => ref.current?.click()}>{children}</button>
      <input ref={ref} type="file" accept={accept} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
    </>
  );
}
export const fileDate = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const when = (t: number): string => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
