export function uuid(): string {
  // crypto.randomUUID 在 http 區網網址下不存在，手機測試時會用到這條路
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** 忽略拉丁聲調、泰文聲調符號、標點、空白與連字號 */
export function normalize(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0e48-\u0e4c]/g, '')
    .replace(/เเ/g, 'แ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '');
}

/** 拼音拼法不只一種：khluen／kluen／klûen 都要找得到 */
export function looseRoman(s: string): string {
  return normalize(s)
    .replace(/kh/g, 'k').replace(/ph|bp/g, 'p').replace(/th|dt/g, 't').replace(/ue/g, 'u')
    .replace(/([a-z])\1+/g, '$1');
}

export function matches(fields: string[], query: string): boolean {
  const words = query.trim().split(/\s+/).filter((w) => normalize(w));
  if (!words.length) return !query.trim();
  const strict = normalize(fields.join(' '));
  const loose = looseRoman(fields.join(' '));
  return words.every((w) => {
    const lw = looseRoman(w);
    return strict.includes(normalize(w)) || (lw.length > 1 && loose.includes(lw));
  });
}

/** 只允許 http(s)，其他 scheme 一律不開 */
export function safeUrl(s: unknown): string {
  if (typeof s !== 'string' || !s.trim()) return '';
  try {
    const u = new URL(s.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}

export const formatTime = (s: number): string => {
  if (!Number.isFinite(s)) return '0:00';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};
export const formatPrecise = (s: number | null): string =>
  s === null ? '未標記' : `${Math.floor(s / 60)}:${(Math.floor((s % 60) * 100 + 1e-6) / 100).toFixed(2).padStart(5, '0')}`;
export const formatBytes = (n: number): string =>
  n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`;
