import { useSyncExternalStore } from 'react';

export interface Settings {
  theme: 'auto' | 'light' | 'dark';
  showRoman: boolean;
  showZh: boolean;
  showFull: boolean;
  focus: boolean;
  sort: 'count' | 'alpha';
}
const DEFAULTS: Settings = { theme: 'auto', showRoman: true, showZh: true, showFull: false, focus: false, sort: 'count' };
const KEY = 'kts:settings';

function clean(v: unknown): Partial<Settings> {
  if (!v || typeof v !== 'object') return {};
  const o = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (['auto', 'light', 'dark'].includes(o.theme as string)) out.theme = o.theme;
  if (['count', 'alpha'].includes(o.sort as string)) out.sort = o.sort;
  for (const k of ['showRoman', 'showZh', 'showFull', 'focus']) if (typeof o[k] === 'boolean') out[k] = o[k];
  return out as Partial<Settings>;
}
function read(): Settings {
  try { return { ...DEFAULTS, ...clean(JSON.parse(localStorage.getItem(KEY) ?? '{}')) }; } catch { return DEFAULTS; }
}

let cur = read();
const listeners = new Set<() => void>();
export function setSettings(p: Partial<Settings>): void {
  cur = { ...cur, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* 內嵌預覽可能禁止 localStorage */ }
  listeners.forEach((l) => l());
}
export const useSettings = (): Settings =>
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => cur);
export const exportSettings = (): Record<string, unknown> => ({ ...cur });
export const importSettings = (v: unknown): void => setSettings(clean(v));
