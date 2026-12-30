export type SpotifyLink =
  | { kind: 'track' | 'playlist'; id: string; url: string }
  | { kind: 'short'; url: string }
  | { kind: 'none' };

const ID = /^[A-Za-z0-9]{22}$/;
export const isTrackId = (s: unknown): s is string => typeof s === 'string' && ID.test(s);
export const trackUrl = (id: string): string => `https://open.spotify.com/track/${id}`;

/** 解析貼上的文字；分享時常附帶歌名，所以先把網址挑出來。 */
export function parseSpotify(text: string): SpotifyLink {
  const uri = text.match(/spotify:(track|playlist):([A-Za-z0-9]{22})(?![A-Za-z0-9])/);
  if (uri) return { kind: uri[1] as 'track', id: uri[2], url: `https://open.spotify.com/${uri[1]}/${uri[2]}` };
  for (const raw of text.match(/https?:\/\/[^\s<>"']+/g) ?? []) {
    let u: URL;
    try { u = new URL(raw); } catch { continue; }
    if (u.hostname === 'open.spotify.com' || u.hostname === 'play.spotify.com') {
      const p = u.pathname.split('/').filter(Boolean).filter((x) => !x.startsWith('intl-') && x !== 'embed');
      if ((p[0] === 'track' || p[0] === 'playlist') && isTrackId(p[1]))
        return { kind: p[0], id: p[1], url: `https://open.spotify.com/${p[0]}/${p[1]}` };
    }
    if (/^(spotify\.link|spotify\.app\.link|spoti\.fi)$/.test(u.hostname) && u.pathname.length > 1) {
      u.protocol = 'https:';
      return { kind: 'short', url: u.href };
    }
  }
  return { kind: 'none' };
}

/** 官方 oEmbed：只拿歌名，拿不到就回 null，由呼叫端存成「待確認」。 */
export async function fetchOEmbed(url: string, timeout = 6000): Promise<{ title: string; id?: string } | null> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeout);
  try {
    const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, { signal: ac.signal, credentials: 'omit' });
    if (!r.ok) return null;
    const j: unknown = await r.json();
    if (!j || typeof j !== 'object') return null;
    const { title, iframe_url } = j as Record<string, unknown>;
    if (typeof title !== 'string' || !title.trim()) return null;
    const link = typeof iframe_url === 'string' ? parseSpotify(iframe_url) : null;
    return { title: title.trim().slice(0, 300), id: link?.kind === 'track' ? link.id : undefined };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}
