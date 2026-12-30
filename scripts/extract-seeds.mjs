// 從開發指令文件擷取 Appendix A / B 的 JSON。教材原樣寫入，歌曲資料去掉私人歌單資訊。
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const src = process.argv[2] ?? path.join(root, 'private/開發指令.md');
const md = fs.readFileSync(src, 'utf8');
const grab = (name) => {
  const m = md.match(new RegExp(`<!-- BEGIN ${name} JSON -->\\s*\`\`\`json\\n([\\s\\S]*?)\\n\`\`\`\\s*<!-- END ${name} JSON -->`));
  if (!m) throw new Error(`找不到 ${name} JSON`);
  JSON.parse(m[1]);
  return m[1] + '\n';
};
// 這份會公開：拿掉私人歌單的名稱與連結，以及網址裡的追蹤參數
const { sourcePlaylistName, sourcePlaylistUrl, ...catalog } = JSON.parse(grab('CATALOG'));
const clean = (k, v) => (k === 'spotifyUrl' ? v.split('?')[0] : v);
fs.writeFileSync(path.join(root, 'data/catalog.seed.json'), JSON.stringify(catalog, clean, 2) + '\n');
fs.writeFileSync(path.join(root, 'private/materials.seed.json'), grab('MATERIALS'));
console.log('已擷取 data/catalog.seed.json 與 private/materials.seed.json');
