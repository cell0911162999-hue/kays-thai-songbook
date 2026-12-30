import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Connect, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const SEED = path.resolve(import.meta.dirname, 'private/materials.seed.json');

/** 只在本機伺服器提供私人教材；build 出來的 dist 不會包含它。 */
function privateMaterials(): Plugin {
  const handler: Connect.NextHandleFunction = (_req, res) => {
    if (!fs.existsSync(SEED)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(SEED).pipe(res);
  };
  return {
    name: 'private-materials',
    configureServer(s) { s.middlewares.use('/__private/materials.seed.json', handler); },
    configurePreviewServer(s) { s.middlewares.use('/__private/materials.seed.json', handler); },
  };
}

const CSP = [
  "default-src 'self'", "script-src 'self' https://www.youtube.com", "frame-src https://www.youtube.com", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  "img-src 'self' data:", "media-src blob:", "connect-src 'self' https://open.spotify.com", "object-src 'none'",
  "base-uri 'none'", "form-action 'none'",
].join('; ');

/** 正式 build 加上 CSP，就算匯入的文字有問題也不能執行腳本。 */
const csp = (): Plugin => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
});

/** 單檔預覽：把私人教材嵌進 HTML，只輸出到 private/，不可公開。 */
const embedPrivate = (): Plugin => ({
  name: 'embed-private',
  transformIndexHtml: () => [{
    tag: 'script', attrs: { type: 'application/json', id: 'private-materials' }, injectTo: 'body-prepend',
    children: fs.readFileSync(SEED, 'utf8').replace(/</g, '\\u003c'),
  }],
});

export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    plugins: single ? [react(), embedPrivate(), viteSingleFile()] : [react(), privateMaterials(), csp()],
    server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/private/**'] } },
    build: single ? { outDir: 'private/preview', emptyOutDir: true } : {},
    test: { include: ['tests/unit/**/*.test.ts'] },
  } as never;
});
