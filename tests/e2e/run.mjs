// 用真的 Chromium 走一遍主要流程。只用合成音訊，不含任何歌曲旋律。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = path.resolve(import.meta.dirname, '../..');
const GROUPS = ['library', 'audio', 'backup', 'youtube', 'chart'];
const group = process.argv[2];
const PORT = 4317;
if (!group) {
  // 共用一個伺服器；各組互不相依，各用自己的瀏覽器同時跑
  const { preview } = await import('vite');
  const server = await preview({ root, logLevel: 'error', preview: { port: PORT, strictPort: true, host: 'localhost' } });
  const codes = await Promise.all(GROUPS.map((g) => new Promise((r) => spawn(process.execPath, [import.meta.filename, g], { stdio: 'inherit' }).on('exit', r))));
  await server.close();
  process.exit(codes.some((c) => c !== 0) ? 1 : 0);
}
const URL_ = `http://localhost:${PORT}/`;
const shots = path.join(import.meta.dirname, 'shots');
fs.mkdirSync(shots, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kts-'));

function wav(file, sec) {
  const rate = 8000, n = rate * sec, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(3000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  fs.writeFileSync(file, b);
  return file;
}
const tone = wav(path.join(tmp, 'tone-12s.wav'), 12);
const tone2 = wav(path.join(tmp, 'tone-6s.wav'), 6);

/** 模擬 YouTube 官方 API：每 0.25 秒才更新位置、未開始就 seekTo 會自己播，和文件描述的行為一致。 */
const FAKE_YT = `(() => {
  window.__yt = { calls: [], error: null };
  class Player {
    constructor(el, o) { this.o = o; this.t = 0; this.shown = 0; this.r = 1; this.s = -1; window.__yt.p = this; window.__yt.ref = el.referrerPolicy; window.__yt.src = el.src;
      this.i = setInterval(() => { if (this.s === 1) { this.t += 0.05 * this.r; if (this.t >= 12) { this.t = 12; this.go(0); } } this.n = (this.n || 0) + 1; if (this.n % 5 === 0) this.shown = this.t; }, 50);
      setTimeout(() => window.__yt.fail ? o.events.onError({ data: window.__yt.fail }) : o.events.onReady(), 50); }
    go(s) { this.s = s; this.o.events.onStateChange({ data: s }); }
    playVideo() { if (this.s === 0) this.t = 0; setTimeout(() => this.go(1), 30); }
    pauseVideo() { this.shown = this.t; setTimeout(() => this.go(2), 10); }
    seekTo(t) { window.__yt.calls.push(t); this.t = t; if (this.s !== 1 && this.s !== 2) this.playVideo(); }
    setPlaybackRate(r) { this.r = r; } getCurrentTime() { return this.shown; } getDuration() { return 12; } destroy() { clearInterval(this.i); window.__yt.dead = (window.__yt.dead || 0) + 1; }
  }
  window.YT = { Player }; window.onYouTubeIframeAPIReady();
})()`;
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: 'light' };
const problems = [];
const results = [];
async function open(opts, oembed = 'fail') {
  const ctx = await browser.newContext(opts);
  await ctx.route('https://open.spotify.com/**', (r) => (oembed === 'fail' ? r.abort() : r.fulfill({ json: oembed, headers: { 'access-control-allow-origin': '*' } })));
  await ctx.route('https://www.youtube.com/**', (r) => (r.request().url().includes('iframe_api') ? r.fulfill({ contentType: 'text/javascript', body: FAKE_YT }) : r.fulfill({ contentType: 'text/html', body: '<body style="background:#222">' })));
  ctx.setDefaultTimeout(5000);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) problems.push(`console ${m.text()}`); });
  await page.goto(URL_);
  await page.getByRole('heading', { name: "Kay's Thai Songbook" }).waitFor();
  return page;
}
const ok = (v, msg) => { if (!v) throw new Error(msg); };
const eq = (a, b, msg = '') => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} 得到 ${JSON.stringify(a)}，應為 ${JSON.stringify(b)}`);
const go = async (p, h) => { await p.goto(URL_ + h); await p.waitForTimeout(120); };
const song = (id, sub) => `#/song/${encodeURIComponent(id)}${sub ? '/' + sub : ''}`;
const btn = (p, name, exact = true) => p.getByRole('button', { name, exact });
const FREQ = 'spotify:6HYMWGMGSdUpE3BepLyCGb', JUST = 'spotify:4DMKLaXbruMqMbujrsOehU', WHAT = 'spotify:1tUzD8aO1QpS2TMR067sEM', MEDLEY = 'custom:whatever-medley', SATHU = 'spotify:0pa70WIyVyI3DY4bcL2vZo', LIPTA = 'spotify:4aMAa266XcIMVxP1jBLs0v';
async function test(name, fn) {
  try { await fn(); results.push([true, name]); console.log(`[${group}] 通過`, name); } catch (e) { results.push([false, name]); console.log(`[${group}] 失敗`, name, '\n   ', e.message.split('\n').slice(0, 6).join('\n    ')); }
}
/** 橫向溢出、按鈕太小、固定列遮住最後一行 */
async function layout(p, label) {
  const r = await p.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const small = [...document.querySelectorAll('button, .btn, .icon-btn, .chip, .tab')].filter((e) => e.offsetParent && !e.closest('.chunks') && !e.matches('.link-btn')).map((e) => [e.textContent || e.ariaLabel, e.getBoundingClientRect()]).filter(([, b]) => b.height < 43.5 || b.width < 43.5).map(([t, b]) => `${t} ${b.width}x${b.height}`);
    return { over: document.documentElement.scrollWidth - w, small };
  });
  ok(r.over <= 0, `${label} 橫向溢出 ${r.over}px`);
  eq(r.small, [], `${label} 觸控目標太小`);
  const clash = await p.evaluate(() => {
    const out = [];
    for (const g of document.querySelectorAll('.chips, .sections-nav, .tabs, .ctls, .row')) { const k = [...g.children].map((e) => e.getBoundingClientRect()); k.forEach((a, i) => { const b = k[i + 1]; if (b && b.top < a.bottom - 1 && b.bottom > a.top + 1 && b.left < a.right - 1 && b.right > a.left) out.push(g.children[i].textContent); }); }
    for (const e of document.querySelectorAll('.player button')) if (e.getBoundingClientRect().bottom > innerHeight + 1) out.push('超出底部 ' + e.textContent);
    return out;
  });
  eq(clash, [], `${label} 元件重疊或被切掉`);
}
const cur = (p) => p.evaluate(() => { const a = document.querySelector('.seek input'); return +a.value; });

const p = await open(phone);
/** 自創例句做的五句教材，不是歌詞 */
async function fixture(timed) {
  const w = [['สวัสดี', 'sà-wàt-dii', '你好'], ['ขอบคุณ', 'kòop-kun', '謝謝'], ['ไปไหน', 'bpai nǎi', '去哪裡'], ['ไปตลาด', 'bpai dtà-làat', '去市場'], ['แล้วเจอกัน', 'láew jer gan', '再見']];
  const line = (i) => ({ id: `f-${i}`, type: 'chunks', start: timed ? i * 2 : null, end: timed ? i * 2 + 2 : null, chunks: [{ thai: w[i][0], roman: w[i][1], zh: w[i][2], color: 0 }] });
  const f = path.join(tmp, 'fixture.json');
  fs.writeFileSync(f, JSON.stringify({ app: 'kays-thai-songbook', schemaVersion: 2, songId: SATHU, materialId: 'fx', status: 'draft', sections: [{ id: 'v', title: '主歌', lines: [line(0)] }, { id: 'c', title: '副歌', lines: [1, 2, 3, 4].map(line) }] }));
  await go(p, '#/settings'); await p.locator('input[type=file]').setInputFiles(f); await btn(p, '確認匯入').click(); await p.getByText('匯入完成').waitFor();
}
if (group === 'library') {

await test('首頁：47 首、1 份自訂、21 組歌手與 3 份教材', async () => {
  await p.getByText('47 首 Spotify 歌曲，1 份自訂內容').waitFor();
  await p.getByText('21 組歌手').waitFor();
  eq(await p.locator('.artist-count', { hasText: '1 份教材' }).count(), 3);
  await layout(p, '首頁');
  await p.screenshot({ path: `${shots}/1-home.png` });
  await btn(p, '有教材').click(); eq(await p.locator('.song-row').count(), 3);
  await btn(p, '待新增').click(); eq(await p.locator('.song-row').count(), 45);
  await btn(p, '所有歌曲').click();
});
await test('歌手頁：LMSY 6、Lipta 7、Plastic Plastic 3', async () => {
  for (const [a, n] of [['LMSY（Lookmhee & Sonya）', 6], ['Lipta', 7], ['Plastic Plastic', 3]]) {
    await go(p, `#/artist/${encodeURIComponent(a)}`);
    eq(await p.locator('.songs').first().locator('.song-row').count(), n, a);
  }
  await go(p, `#/artist/Lipta`); await p.getByRole('heading', { name: '也有演唱' }).waitFor(); await layout(p, '歌手頁');
  await p.screenshot({ path: `${shots}/2-artist.png` });
});
await test('搜尋拼音、回上一頁保留搜尋', async () => {
  await go(p, '#/');
  await p.getByRole('searchbox').fill('kluen'); eq(await p.locator('.song-row').count(), 1);
  await p.locator('.song-link').click(); await p.getByRole('heading', { level: 1 }).waitFor(); await p.goBack();
  eq(await p.getByRole('searchbox').inputValue(), 'kluen');
  await p.getByRole('searchbox').fill('same frequency'); eq(await p.locator('.song-row').count(), 1);
  await p.getByRole('searchbox').fill('');
});
await test('三份教材連對歌，Whatever 原曲和組曲分開', async () => {
  for (const [id, n] of [[FREQ, 26], [JUST, 20], [MEDLEY, 30]]) {
    await go(p, song(id)); await p.locator('.line').first().waitFor();
    eq(await p.locator('.line').count(), n, id); await p.getByText('草稿，待核對').first().waitFor(); await layout(p, id);
  }
  await go(p, song(FREQ)); await p.getByText('版本待核對').waitFor(); await p.screenshot({ path: `${shots}/3-song.png` });
  await p.locator('.chunks').first().scrollIntoViewIfNeeded(); await p.evaluate(() => document.querySelector('.sections-nav').scrollIntoView()); await p.screenshot({ path: `${shots}/4-lyrics.png` });
  await go(p, song(WHAT)); await p.getByText('相關組曲教材').waitFor(); eq(await p.locator('.line').count(), 0);
  await p.getByRole('link', { name: '新增三語教材' }).waitFor(); await layout(p, '無教材頁'); await p.screenshot({ path: `${shots}/5-no-material.png` });
});
await test('顯示開關、專注、手動切句、語塊收藏與筆記', async () => {
  await go(p, song(FREQ));
  await btn(p, '拼音').click(); eq(await p.locator('.chunk .roman').count(), 0); await btn(p, '拼音').click();
  await btn(p, '中文').click(); eq(await p.locator('.chunk .zh').count(), 0); await btn(p, '中文').click();
  await btn(p, '全行翻譯').click(); ok(await p.locator('.full').count() > 0, '沒有全行翻譯'); await btn(p, '全行翻譯').click();
  await btn(p, '下一句').click(); await btn(p, '下一句').click();
  ok(await p.locator('.line').nth(2).evaluate((e) => e.classList.contains('current')), '沒有切到第三句');
  await btn(p, '專注').click(); eq(await p.locator('.line').count(), 26, '專注時歌詞不完整'); ok(!await p.locator('.song-head').isVisible(), '專注時沒收起歌曲資料'); await layout(p, '專注'); await p.screenshot({ path: `${shots}/6-focus.png` }); await btn(p, '專注').click();
  await p.locator('.line').nth(2).locator('.chunk').first().click(); await btn(p, '收藏語塊').click(); await btn(p, '取消收藏').waitFor();
  await p.getByLabel('詞法或句型筆記').fill('測試筆記'); await btn(p, '儲存筆記').click(); await p.getByText('筆記已儲存').waitFor();
  await p.screenshot({ path: `${shots}/7-chunk.png` }); await btn(p, '關閉').click();
  await p.waitForTimeout(400); await p.reload(); await p.locator('.line.current').waitFor();
  ok(await p.locator('.line').nth(2).evaluate((e) => e.classList.contains('current')), '重新整理後沒回到原句');
  await go(p, '#/'); await p.locator('.continue').getByText('第 3 句').waitFor(); await p.screenshot({ path: `${shots}/8-continue.png` });
  await go(p, '#/chunks'); eq(await p.locator('.card').count(), 1); await p.getByText('測試筆記').waitFor();
  await btn(p, '隱藏中文自測').click(); await p.getByText('點一下看中文').waitFor(); await p.locator('.card-face').click(); eq(await p.getByText('點一下看中文').count(), 0); await layout(p, '語塊頁');
});
await test('最後一行不被播放列遮住', async () => {
  await go(p, song(FREQ)); await p.locator('.line').last().waitFor(); await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(200);
  const [a, b] = await p.evaluate(() => [[...document.querySelectorAll('.line')].at(-1).getBoundingClientRect().bottom, document.querySelector('.player').getBoundingClientRect().top]);
  ok(a <= b, `最後一行底 ${a} 被播放列頂 ${b} 蓋住`);
});
await test('新增教材：只貼一句泰文 → 部分完成', async () => {
  await go(p, song(SATHU, 'import')); await btn(p, '只有原文').click(); await p.getByLabel('歌詞文字').fill('สวัสดี'); await btn(p, '預覽').click(); await p.getByText('預覽：1 句').waitFor(); await btn(p, '加入教材').click();
  await p.locator('.sections-nav').waitFor(); await p.getByText('部分完成').first().waitFor(); await p.getByText('拼音待補').waitFor();
});
await test('三語貼上、接著加副歌、重新整理仍在', async () => {
  await go(p, song(SATHU, 'import')); await p.getByLabel('加到').selectOption('new'); await p.getByLabel('段落名稱').fill('副歌');
  await p.getByLabel('歌詞文字').fill('สวัสดี / คุณ\nsà-wàt-dii / kun\n你好 / 你\n\nขอบคุณ\nkòop-kun\n謝謝'); await btn(p, '預覽').click(); await p.screenshot({ path: `${shots}/9-paste.png` }); await btn(p, '加入教材').click();
  await p.locator('.sections-nav').waitFor(); await p.reload(); await p.locator('.line').first().waitFor(); eq(await p.locator('.line').count(), 3);
});
const aiJson = (songId) => JSON.stringify({ schemaVersion: 2, songId, materialId: 'draft', status: 'partial', sections: [{ id: 'b', title: '橋段', lines: [{ id: 'b-1', type: 'chunks', start: 3, end: 4, chunks: [{ thai: 'ไป', roman: 'bpai', zh: '去', color: 0 }, { thai: 'ไหน', roman: '', zh: '哪裡', color: 1 }] }, { id: 'b-2', type: 'plain', text: '<img src=x onerror=alert(1)>' }] }] });
await test('AI 整理結果匯入：不採用時間碼、不執行 HTML、重複匯入不增加', async () => {
  for (const round of [1, 2]) {
    await go(p, '#/'); await go(p, song(SATHU, 'import')); await p.getByRole('tab', { name: '匯入整理結果' }).click();
    await p.getByLabel('整理好的 JSON').fill('這是結果：\n```json\n' + aiJson(SATHU) + '\n```'); await btn(p, '預覽').click();
    await p.getByText(round === 1 ? '會加入 2 句' : '會加入 0 句').waitFor(); if (round === 1) await layout(p, '匯入預覽'); await btn(p, '確認匯入').click();
    if (round === 2) await p.getByText('沒有新的內容').waitFor();
  }
  await go(p, song(SATHU)); await p.locator('.line').first().waitFor(); eq(await p.locator('.line').count(), 5); await p.getByText('<img src=x').waitFor(); eq(await p.locator('.line img').count(), 0); eq(await p.locator('.line-pick small').count(), 0);
});
await test('壞掉的 JSON 會說明原因', async () => {
  await go(p, song(SATHU, 'import')); await p.getByRole('tab', { name: '匯入整理結果' }).click(); await p.getByLabel('整理好的 JSON').fill('{"sections": ['); await btn(p, '預覽').click(); await p.getByText('這不是完整的 JSON').waitFor();
});
await test('逐句編輯：拆分、改色、自動儲存、還原', async () => {
  await go(p, song(SATHU, 'edit')); await p.locator('.ed-preview').nth(2).click();
  await p.getByLabel('語塊 1 泰文').fill('ขอบ/คุณ'); await p.getByLabel('語塊 1 拼音').fill('kòop/kun'); await p.getByLabel('語塊 1 中文').fill('謝謝/你'); await btn(p, '拆分').click(); eq(await p.locator('.ed-chunk').count(), 2);
  await btn(p, '玫瑰').first().click(); await p.getByText('已儲存', { exact: true }).waitFor(); await layout(p, '編輯'); await p.locator('.ed-chunk').first().scrollIntoViewIfNeeded(); await p.screenshot({ path: `${shots}/10-edit.png` });
  await p.reload(); await p.locator('.ed-preview').first().waitFor(); eq(await p.locator('.ed-preview').nth(2).locator('.chunk').count(), 2); ok(await p.locator('.ed-preview').nth(2).locator('.chunk.c3').count() === 1, '顏色沒存');
  await p.getByText(/^前一版本/).click(); await btn(p, '還原').first().click(); await p.getByRole('dialog').getByRole('button', { name: '還原' }).click(); await p.getByText('已還原').waitFor(); eq(await p.locator('.ed-preview').nth(2).locator('.chunk').count(), 1);
});
await test('打完字立刻離開也有存', async () => {
  await go(p, song(SATHU, 'edit')); await p.getByLabel('來源或截圖檔名').fill('截圖-01.png'); await p.getByRole('link', { name: '回歌曲' }).click(); await p.waitForTimeout(300); await p.reload(); await go(p, song(SATHU, 'edit')); eq(await p.getByLabel('來源或截圖檔名').inputValue(), '截圖-01.png');
});
await test('複製教材整理指令', async () => {
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write']); await go(p, song(SATHU, 'import')); await btn(p, '複製教材整理指令').click(); await p.getByText('指令已複製').waitFor();
  const t = await p.evaluate(() => navigator.clipboard.readText()); ok(t.includes(SATHU) && t.includes('ASIA7') && !t.includes('〔'), '指令沒帶入歌曲資料');
});
const NEW = '1234567890ABCDEFGHIJKL';
await test('貼 Spotify 連結：查不到也能先存、不重複建立', async () => {
  await go(p, '#/add'); await p.getByLabel('Spotify 分享連結').fill(`聽聽看 https://open.spotify.com/track/${NEW}?si=x`); await btn(p, '下一步').click(); await p.getByText('現在拿不到這首歌的資料').waitFor(); await layout(p, '新增'); await btn(p, '先存起來').click(); await p.getByText('歌名或歌手還沒確認').waitFor();
  await go(p, '#/add'); await p.getByLabel('Spotify 分享連結').fill(`spotify:track:${NEW}`); await btn(p, '下一步').click(); await p.getByText('這首已經在歌庫裡').waitFor();
  await btn(p, '補上資料').click(); await p.getByRole('textbox', { name: '歌名' }).fill('新歌'); await p.getByLabel('歌手，多位用頓號分開').fill('Lipta'); await btn(p, '更新資料').click(); await p.getByText('歌曲資料已更新').waitFor(); await go(p, '#/artist/Lipta'); eq(await p.locator('.songs').first().locator('.song-row').count(), 8);
});
await test('oEmbed 有回應時帶入歌名，短網址解析出 ID', async () => {
  const q = await open(phone, { title: 'Test Title', iframe_url: `https://open.spotify.com/embed/track/${NEW}?utm=x` });
  await go(q, '#/add'); await q.getByLabel('Spotify 分享連結').fill('https://spotify.link/AbCdEf'); await btn(q, '下一步').click(); await q.getByLabel('歌名').waitFor(); eq(await q.getByLabel('歌名').inputValue(), 'Test Title');
  await btn(q, '先存起來').click(); await q.waitForURL(`**/${encodeURIComponent('spotify:' + NEW)}`); await q.context().close();
});
await test('手動新增後補官方連結：合併到既有歌曲', async () => {
  await go(p, '#/add'); await p.getByRole('tab', { name: '手動新增' }).click(); await p.getByLabel('名稱').fill('戀愛那首'); await btn(p, '加入歌庫').click(); await p.getByRole('heading', { name: '戀愛那首' }).waitFor();
  await btn(p, '歌曲資料').click(); await p.getByLabel('播放連結').fill(`https://open.spotify.com/track/${LIPTA.slice(8)}`); await p.getByLabel('我的中文暱稱').fill('戀愛許可'); await btn(p, '更新資料').click(); await p.getByText('會併過去').waitFor(); await btn(p, '合併').click(); await p.getByText('已合併').waitFor(); await p.getByText('戀愛許可').first().waitFor();
  await go(p, '#/'); await p.getByRole('searchbox').fill('戀愛'); eq(await p.locator('.song-row').count(), 1); await p.getByRole('searchbox').fill('');
});
await test('CSV 匯入預覽：新增與重複', async () => {
  await go(p, '#/add'); await p.getByRole('tab', { name: '匯入資料' }).click(); await p.getByLabel('貼上 JSON 或 CSV').fill(`spotifyTrackId,title,artist,spotifyUrl\nABCDEFGHIJKLMNOPQRSTUV,CSV 歌,BOWKYLION,\n${LIPTA.slice(8)},x,Lipta,`); await btn(p, '預覽').click(); await p.getByText('新歌曲 1 首，已在歌庫的 1 首').waitFor(); await btn(p, '確認匯入').click(); await p.getByText('匯入完成').waitFor();
});

}

// ── 音訊 ──
const importTone = async (id, f) => { await go(p, song(id)); await p.locator(".song-head").waitFor(); if (await btn(p, "加入跟唱來源").count()) await btn(p, "加入跟唱來源").click(); await p.locator(".audio-import input").setInputFiles(f); await btn(p, '播放').waitFor(); await p.waitForFunction(() => !document.querySelector('.seek input').disabled); };
const seek = (v) => p.locator('.seek input').evaluate((e, x) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, x); e.dispatchEvent(new Event('input', { bubbles: true })); }, String(v));
if (group === 'audio') {
await fixture(false);
await test('匯入音訊、播放、暫停、拖曳、速度', async () => {
  await importTone(SATHU, tone); await layout(p, '播放列'); await p.screenshot({ path: `${shots}/11-player.png` });
  await btn(p, '播放').click(); await p.waitForTimeout(900); ok(await cur(p) > 0.4, '時間沒有前進'); await btn(p, '暫停').click(); const t = await cur(p); await p.waitForTimeout(400); ok(Math.abs(await cur(p) - t) < 0.05, '暫停後還在走');
  await seek(8); ok(Math.abs(await cur(p) - 8) < 0.1, '拖曳沒到位'); await p.locator('.ctl', { hasText: '速度' }).click(); await p.locator('.ctl', { hasText: '0.85×' }).waitFor();
  await btn(p, '播放').click(); const a = await cur(p); await p.waitForTimeout(1500); const d = await cur(p) - a; ok(d > 0.9 && d < 1.5, `0.85 倍速 1.5 秒走了 ${d}`); await btn(p, '暫停').click();
});
await test('A–B：無效範圍不能啟用、連續循環、取消後正常走', async () => {
  await btn(p, '循環：不循環').click(); await p.screenshot({ path: `${shots}/12-loop.png` }); ok(await btn(p, '循環 A–B').isDisabled(), '沒設定就能啟用'); ok(await p.locator('.option', { hasText: '這一句' }).isDisabled(), '沒時間碼卻能單句循環');
  await p.locator('.ab-point').nth(0).getByRole('button', { name: '取目前位置' }).click(); await p.locator('.ab-point').nth(1).getByRole('button', { name: '取目前位置' }).click(); ok(await btn(p, '循環 A–B').isDisabled(), 'A=B 卻能啟用'); await p.getByText('A 必須早於 B').waitFor();
  for (let i = 0; i < 4; i++) await btn(p, 'A 點 減 0.5 秒').click(); for (let i = 0; i < 2; i++) await btn(p, 'B 點 減 0.5 秒').click();
  await btn(p, '循環 A–B').click(); await btn(p, '關閉').click(); await btn(p, '播放').click();
  const s = []; for (let i = 0; i < 70; i++) { s.push(await cur(p)); await p.waitForTimeout(60); }
  const lo = Math.min(...s.slice(3)), hi = Math.max(...s.slice(3)); const back = s.filter((x, i) => i && x < s[i - 1] - 0.3).length; ok(back >= 2, `只循環 ${back} 次`); ok(hi - lo < 1.15, `範圍跑掉 ${lo}–${hi}`);
  await btn(p, '循環：A–B').click(); await p.locator('.option', { hasText: '不循環' }).click(); await btn(p, '關閉').click(); await p.waitForTimeout(1800); ok(await cur(p) > hi + 0.2 || await btn(p, '播放').count(), '取消循環後沒有往下走'); if (await btn(p, '暫停').count()) await btn(p, '暫停').click();
});
await test('整首循環會從頭再來', async () => {
  await p.locator('.ctl', { hasText: '不循環' }).click(); await p.locator('.option', { hasText: '整首' }).click(); await btn(p, '關閉').click(); await seek(11.6); await btn(p, '播放').click(); await p.waitForTimeout(1300); const t = await cur(p); ok(t < 3 && await btn(p, '暫停').count(), `停在 ${t}`); await btn(p, '暫停').click();
});
await test('標記時間、撤銷、預聽、儲存；播放時自動跟到該句', async () => {
  await go(p, song(SATHU, 'timing')); await p.locator('.mark').waitFor(); await p.waitForFunction(() => !document.querySelector('.mark').disabled);
  for (const t of [0.5, 2, 4, 6, 8]) { await seek(t); await p.locator('.mark').click(); }
  await seek(1); await p.locator('.mark').click(); await p.getByText('終點必須晚於起點').waitFor();
  await seek(10); await btn(p, '標記最後一句終點').click(); await btn(p, '撤銷').click(); await btn(p, '標記最後一句終點').click(); await btn(p, '終點減 0.1 秒').click(); await layout(p, '標記時間'); await p.screenshot({ path: `${shots}/13-timing.png` });
  await btn(p, '預聽這句').click(); await p.waitForTimeout(400); await btn(p, '暫停').waitFor(); await btn(p, '暫停').click();
  await btn(p, '儲存').click(); await p.getByText('已儲存 5 句的時間').waitFor(); await btn(p, '離開').click();
  await p.locator('.line-pick small').first().waitFor(); eq(await p.locator('.line-pick small').count(), 5);
  await p.waitForFunction(() => !document.querySelector('.seek input').disabled); await p.locator('.line').nth(1).locator('.line-pick').click(); ok(Math.abs(await cur(p) - 2) < 0.1, '點行沒有跳到該句'); await seek(3.5); await btn(p, '播放').click(); await p.waitForTimeout(1000); ok(await p.locator('.line').nth(2).evaluate((e) => e.classList.contains('current')), '沒有跟到第三句');
  await p.locator('.ctl').first().click(); await p.locator('.option', { hasText: '這一句' }).click(); await btn(p, '關閉').click(); await p.waitForTimeout(2600); const t = await cur(p); ok(t >= 3.9 && t <= 6.1, `單句循環跑到 ${t}`); ok(await p.locator('.line').nth(2).evaluate((e) => e.classList.contains('current')), '循環時跳句');
  await btn(p, '下一句').click(); await p.waitForTimeout(200); const n = await cur(p); ok(n >= 5.95 && n < 7, `下一句沒有移動循環 ${n}`); await btn(p, '暫停').click();
});
await test('一段循環', async () => {
  await p.locator('.line').nth(1).locator('.line-pick').click(); await p.locator('.ctl').first().click(); await p.locator('.option', { hasText: '這一段' }).click(); await btn(p, '關閉').click(); await seek(9.5); await btn(p, "播放").click(); await p.waitForTimeout(1000); const t = await cur(p); ok(t >= 1.9 && t < 3.5, `段落循環跑到 ${t}`);
});
await test('手動捲動時停止跟隨，可回到目前句', async () => {
  await p.mouse.wheel(0, 300); await btn(p, '回到目前這句').click(); eq(await btn(p, '回到目前這句').count(), 0);
});
await test('換歌停掉上一首，回來恢復自己的設定；重開後音訊仍在', async () => {
  await importTone(LIPTA, tone2); eq(await btn(p, '暫停').count(), 0, '上一首還在播'); await p.locator('.ctl', { hasText: '不循環' }).waitFor(); await p.locator('.seek', { hasText: '0:06' }).waitFor();
  await p.goto(URL_); await go(p, song(SATHU)); await p.waitForFunction(() => document.querySelector('.seek input')?.disabled === false); await p.locator('.ctl', { hasText: '這一段' }).waitFor(); await p.locator('.ctl', { hasText: '0.85×' }).waitFor();
});
await test('音訊檔壞掉時說明原因', async () => {
  const bad = path.join(tmp, 'bad.mp3'); fs.writeFileSync(bad, 'not audio'); await go(p, song(FREQ)); await btn(p, "加入跟唱來源").click(); await p.locator('.audio-import input').setInputFiles(bad); await p.getByText('無法播放這個檔案').waitFor();
});
await test('版本沒確認前不能標時間', async () => {
  await go(p, song(FREQ, 'timing')); await p.getByText('時間碼只適用其中一個').waitFor(); eq(await p.locator('.mark').count(), 0);
});
}

if (group === 'backup') {
await fixture(true);
await importTone(SATHU, tone);
await p.locator('.chunk').first().click(); await btn(p, '收藏語塊').click(); await btn(p, '取消收藏').waitFor();
await test('備份匯出 → 全新瀏覽器匯入 → 資料一致且不含音訊', async () => {
  await go(p, '#/settings'); await layout(p, '設定'); const [d] = await Promise.all([p.waitForEvent('download'), btn(p, '匯出整個歌庫').click()]); const f = path.join(tmp, 'b.json'); await d.saveAs(f); const j = JSON.parse(fs.readFileSync(f)); ok(!('audio' in j) && !fs.readFileSync(f, 'utf8').includes('tone-12s'), '備份含音訊資料');
  const q = await open({ viewport: { width: 1280, height: 860 } }); await go(q, '#/settings'); await q.locator('input[type=file]').setInputFiles(f); await q.getByText('備份內容').waitFor(); await btn(q, '確認匯入').click(); await q.getByText('匯入完成').waitFor(); await q.reload();
  await go(q, song(SATHU)); await q.locator('.line').first().waitFor(); eq(await q.locator('.line').count(), 5); eq(await q.locator('.line-pick small').count(), 5); await go(q, '#/chunks'); eq(await q.locator('.card').count(), 1);
  await layout(q, '桌面語塊'); await go(q, '#/'); await layout(q, '桌面首頁'); await q.screenshot({ path: `${shots}/14-desktop-home.png` }); await go(q, song(JUST)); await q.locator('.line').first().waitFor(); await layout(q, '桌面歌曲'); await q.screenshot({ path: `${shots}/15-desktop-song.png` });
  await go(q, '#/settings'); await q.getByText('匯入之前').waitFor(); await btn(q, '還原').first().click(); await q.getByRole('dialog').getByRole('button', { name: '還原' }).click(); await q.getByText('歌庫已還原').waitFor(); await go(q, song(SATHU)); await q.getByRole('link', { name: '新增三語教材' }).waitFor(); await q.context().close();
});
await test('刪除歌曲會先確認並說明影響', async () => {
  await go(p, song(SATHU)); await btn(p, '歌曲資料').click(); await btn(p, '刪除歌曲').click(); await p.getByText('連同5 句教材').waitFor(); await btn(p, '取消').click(); await btn(p, '關閉').click(); await p.locator('.line').first().waitFor();
});
await test('深色模式與 320px 小螢幕', async () => {
  const q = await open({ ...phone, viewport: { width: 320, height: 640 }, colorScheme: 'dark' });
  for (const h of ['#/', song(FREQ), song(MEDLEY), song(JUST, 'edit'), song(SATHU), '#/settings', '#/add']) { await go(q, h); await layout(q, `320 ${h}`); }
  await go(q, song(JUST)); await q.locator('.line').first().waitFor(); await q.evaluate(() => document.querySelector('.sections-nav').scrollIntoView()); await q.screenshot({ path: `${shots}/16-dark.png` }); await q.context().close();
});
await test('dist 不含私人教材', async () => {
  const seed = JSON.parse(fs.readFileSync(path.join(root, 'private/materials.seed.json'))); const all = fs.readdirSync(path.join(root, 'dist'), { recursive: true }).filter((x) => /\.(js|html|css|json)$/.test(x)).map((x) => fs.readFileSync(path.join(root, 'dist', x), 'utf8')).join('\n');
  for (const s of seed.songs) for (const sec of s.sections) for (const l of sec.lines) for (const c of l.chunks ?? []) if (c.thai.length > 12) ok(!all.includes(c.thai), `dist 出現教材文字`);
});
}

if (group === 'youtube') {
const VID = 'AbCdEfGhI_1', VID2 = 'ZyXwVuTsR-2';
const loaded = () => p.waitForFunction(() => document.querySelector('.seek input')?.disabled === false);
const addVideo = async (v) => { await p.getByLabel('YouTube 影片連結').fill(v); await btn(p, '加入影片').click(); await p.getByText('影片已加入').waitFor(); await loaded(); };
const starts = () => p.locator('.line-pick small').allTextContents();
await fixture(false);
await test('加入影片：壞連結說明原因，好連結顯示播放器', async () => {
  await go(p, song(SATHU)); await btn(p, '加入跟唱來源').click(); await p.getByLabel('YouTube 影片連結').fill('https://evil.com/watch?v=' + VID); await btn(p, '加入影片').click(); await p.getByText('看不到 YouTube 影片連結').waitFor();
  await addVideo(`聽 https://youtu.be/${VID}?si=x`); const b = await p.locator('.yt iframe').boundingBox(); ok(b.width >= 200 && b.height >= 200, '播放器小於 200px'); await layout(p, 'YouTube');
  eq(await p.evaluate(() => window.__yt.ref), 'strict-origin-when-cross-origin'); await p.getByText('這首還沒標時間').waitFor(); ok((await p.evaluate(() => window.__yt.src)).includes(VID), '影片 ID 不對');
});
await test('拖曳不會自己播；播放、暫停、變速', async () => {
  await seek(3); await p.waitForTimeout(300); eq(await btn(p, '播放').count(), 1, '拖曳後自己播了'); ok(Math.abs(await cur(p) - 3) < 0.1, '位置沒更新');
  await btn(p, '播放').click(); await p.waitForTimeout(1000); const t = await cur(p); ok(t > 3.4 && t < 4.4, `播了 1 秒在 ${t}`); await p.locator('.ctl', { hasText: '速度' }).click(); await p.locator('.ctl', { hasText: '0.75×' }).waitFor(); await btn(p, '暫停').click(); const a = await cur(p); await p.waitForTimeout(400); ok(Math.abs(await cur(p) - a) < 0.3, '暫停後還在走');
});
await test('用影片標時間、自動跟句、單句循環', async () => {
  await go(p, song(SATHU, 'timing')); await p.waitForFunction(() => document.querySelector('.mark')?.disabled === false);
  const first = p.locator('.timing-list li').first(); for (const x of ['สวัสดี', 'sà-wàt-dii', '你好']) ok(await first.getByText(x).isVisible(), `標時間沒有顯示 ${x}`);
  await btn(p, '中文').click(); eq(await first.getByText('你好').count(), 0); await btn(p, '中文').click();
  for (const t of [0.5, 2, 4, 6, 8]) { await seek(t); await p.locator('.mark').click(); } await seek(10); await btn(p, '標記最後一句終點').click(); await layout(p, 'YouTube 標時間'); await p.screenshot({ path: `${shots}/18-yt-timing.png` }); await btn(p, '儲存').click(); await p.getByText('已儲存 5 句的時間').waitFor(); await btn(p, '離開').click();
  await loaded(); eq(await p.getByText('沒標時間').count() + await p.getByText('還沒標時間').count(), 0, '標完還在提示'); await p.locator('.line').nth(1).locator('.line-pick').click(); await p.locator('.ctl').first().click(); await p.locator('.option', { hasText: '這一句' }).click(); await btn(p, '關閉').click(); await btn(p, '播放').click();
  const s = []; for (let i = 0; i < 75; i++) { s.push(await cur(p)); await p.waitForTimeout(60); } const back = s.filter((x, i) => i && x < s[i - 1] - 0.8).length; ok(back >= 1, '沒有循環'); ok(Math.max(...s) < 4.4 && Math.min(...s.slice(3)) > 1.9, `範圍跑掉 ${Math.min(...s.slice(3))}–${Math.max(...s)}`);
  ok(await p.locator('.line').nth(1).evaluate((e) => e.classList.contains('current')), '循環時跳句'); await p.screenshot({ path: `${shots}/17-yt.png` });
  await p.locator('.ctl').first().click(); await p.locator('.option', { hasText: '不循環' }).click(); await btn(p, '關閉').click(); await p.waitForFunction(() => document.querySelectorAll('.line')[2].classList.contains('current')); await btn(p, '暫停').click();
});
await test('影片和音訊檔的時間碼分開，切換會換回', async () => {
  const before = await starts(); eq(before.length, 5); await p.locator('.ctl').first().click(); await p.locator('.audio-import input').setInputFiles(tone); await p.getByText('音訊已存在').waitFor(); await btn(p, '關閉').click(); await loaded(); eq(await starts(), [], '音訊檔沿用了影片時間碼'); eq(await p.locator('.yt').count(), 0);
  await p.locator('.ctl').first().click(); await btn(p, 'YouTube').click(); await p.locator('.yt').waitFor(); await p.waitForTimeout(200); eq(await starts(), before, '切回影片時間碼不見'); await loaded();
  await p.locator('.ctl').first().click(); await btn(p, '換一支影片').click(); await addVideo(`https://www.youtube.com/watch?v=${VID2}`); eq(await starts(), [], '換影片沿用舊時間碼');
  await p.reload(); await p.locator('.yt').waitFor(); await loaded();
});
await test('捲動時影片不會蓋住任何內容（手機、平板、桌面）', async () => {
  for (const [w, h] of [[390, 844], [700, 900], [860, 700], [900, 640], [1440, 900]]) {
    await p.setViewportSize({ width: w, height: h });
    for (const y of [0, 150, 350, 600, 1200]) {
      await p.evaluate((v) => scrollTo(0, v), y); await p.waitForTimeout(60);
      const hit = await p.evaluate(() => { const v = document.querySelector('.yt').getBoundingClientRect(); return [...document.querySelectorAll('.bar, .song-head, .tabs, .chips, .sections-nav, .review-note, .line, .sec-title')].filter((e) => { if (getComputedStyle(e).position === 'sticky' && v.bottom <= e.getBoundingClientRect().bottom) return false; const r = e.getBoundingClientRect(); return r.width && r.left < v.right - 1 && r.right > v.left + 1 && r.top < v.bottom - 1 && r.bottom > v.top + 1; }).map((e) => e.className); });
      eq(hit, [], `${w}px 捲到 ${y} 被影片蓋住`);
    }
    await layout(p, `${w}px`);
    if (w === 900) { await p.evaluate(() => scrollTo(0, 400)); await p.screenshot({ path: `${shots}/19-yt-desktop.png` }); }
  }
  await p.setViewportSize({ width: 390, height: 844 });
});
await test('離開歌曲會關掉影片；備份帶著影片連結與兩組時間碼', async () => {
  const d = await p.evaluate(() => window.__yt.dead || 0); await p.locator('.bar a').click(); await p.waitForFunction((n) => (window.__yt.dead || 0) > n, d); await go(p, '#/settings'); const [x] = await Promise.all([p.waitForEvent('download'), btn(p, '匯出整個歌庫').click()]); const f = path.join(tmp, 'y.json'); await x.saveAs(f); const j = JSON.parse(fs.readFileSync(f));
  eq(j.tracks.find((t) => t.id === SATHU).user.youtubeId, VID2); eq(Object.keys(j.materials.find((m) => m.songId === SATHU).otherTimes), [`yt:${VID}`]);
});
await test('影片不能嵌入時說明原因', async () => {
  await p.addInitScript(() => { let v; Object.defineProperty(window, '__yt', { get: () => v, set: (x) => { v = x; v.fail = 150; } }); }); await p.reload(); await go(p, song(SATHU)); await p.getByText('不允許在其他網站播放').waitFor();
});
}
if (group === 'chart') {
  // 自創例句與隨意和弦，不是任何歌曲
  const sheet = 'Key: G\nCapo 2\n\nIntro: | G | D/F# | Em7 | C |\ne|--0--3--|\nB|--1--0--|\n\n[主歌]\n[G]สวัส[D]ดี\n\nChorus\nEm    C\nขอบคุณ\n[G]ไปไหน [D]ไปตลาด\n[C]ฝนตก\n\nOutro\nG  D  x2\n';
  await test('匯入譜的檔案，按一下就看到和弦、歌詞、前奏、尾奏', async () => {
    await fixture(false); await go(p, song(SATHU)); await p.getByRole('link', { name: '吉他譜', exact: true }).click();
    ok((await p.getByRole('textbox').inputValue()).includes('# 主歌\nสวัสดี'), '沒有先帶入歌詞'); ok(await btn(p, '儲存吉他譜').isDisabled(), '沒有和弦不該能存');
    const f = path.join(tmp, 'sheet.txt'); fs.writeFileSync(f, sheet); await p.locator('input[type=file]').setInputFiles(f);
    await p.getByText('3 句歌詞和教材對上了').waitFor(); await p.getByText('這 1 句和教材對不上').waitFor(); await p.getByText('教材裡有 1 句不在譜裡').waitFor(); await layout(p, '譜編輯');
    await p.screenshot({ path: `${shots}/20-chart-edit.png` }); await btn(p, '儲存吉他譜').click(); await p.locator('.bars').waitFor();
    await go(p, song(SATHU)); await p.getByRole('link', { name: '吉他譜', exact: true }).click();
    eq(await p.locator('.chart .sec-title').allTextContents(), ['Intro', '主歌', 'Chorus', 'Outro']);
    eq(await p.locator('.bars span').allTextContents(), ['G', 'D/F#', 'Em7', 'C']); ok((await p.locator('.tab-lines').textContent()).startsWith('e|--0--3--|'), '六線譜');
    eq(await p.locator('.chart .line').first().locator('.piece').evaluateAll((e) => e.map((x) => [x.children[0].textContent.trim(), x.children[1].textContent])), [['G', 'สวัส'], ['D', 'ดี']]);
    ok(await p.locator('.chart .line').first().getByText('sà-wàt-dii').isVisible(), '沒有拼音'); await layout(p, '吉他譜');
    const tops = await p.locator('.chart .line').first().locator('.piece > :last-child').evaluateAll((e) => e.map((x) => Math.round(x.getBoundingClientRect().top))); ok(Math.max(...tops) - Math.min(...tops) <= 1, `同一句的字高低不齊 ${tops}`); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200); await p.screenshot({ path: `${shots}/21-chart.png`, fullPage: true });
  });
  await test('移調會記住；320px 與桌面不溢出', async () => {
    await btn(p, '升半音').click(); await btn(p, '升半音').click(); await p.locator('output', { hasText: '+2' }).waitFor(); eq(await p.locator('.bars span').allTextContents(), ['A', 'E/G#', 'F#m7', 'D']);
    await p.reload(); await p.locator('.bars').waitFor(); eq(await p.locator('.used .chord').first().textContent(), 'A');
    for (const w of [320, 390, 900, 1440]) { await p.setViewportSize({ width: w, height: 844 }); await layout(p, `吉他譜 ${w}`); }
    await p.setViewportSize({ width: 390, height: 844 });
  });
  await test('重新編輯內容不變；移除可以；教材歌詞不受影響', async () => {
    await p.getByRole('link', { name: '編輯吉他譜' }).click(); ok((await p.getByRole('textbox').inputValue()).includes('[G]สวัส[D]ดี'), '和弦沒寫回');
    await btn(p, '儲存吉他譜').click(); await p.locator('.bars').waitFor(); eq(await p.locator('.chart .line').count(), 5);
    await p.getByRole('link', { name: '編輯吉他譜' }).click(); await btn(p, '移除').click(); await p.getByText('吉他譜已移除').waitFor(); eq(await p.locator('.lyrics .line').count(), 5);
  });
  await test('一次匯入兩份譜，按一下切換，各自移調，重開後記得', async () => {
    await go(p, song(SATHU, 'chords')); await p.getByLabel('吉他譜文字').fill('=== 簡易版 ===\nC = x32010\n# Intro\n| C | G |\n# 主歌\n[C]สวัสดี\n[?]ขอบคุณ\n=== 原版 ===\nC#m7 = x46454\n# 主歌\n[C#m7]สวัสดี');
    await btn(p, '儲存吉他譜').click(); await p.locator('.bars').waitFor(); eq(await p.locator('.used svg').count(), 1); await p.getByText('待補和弦').waitFor();
    await btn(p, '升半音').click(); await p.locator('output', { hasText: '+1' }).waitFor(); eq(await p.locator('.used svg').count(), 0);
    await btn(p, '原版').click(); await p.locator('.used', { hasText: 'C#m7' }).waitFor(); eq(await p.locator('output').textContent(), '0'); await layout(p, '兩份譜');
    await p.reload(); await p.locator('.used', { hasText: 'C#m7' }).waitFor(); await btn(p, '簡易版').click(); await p.locator('output', { hasText: '+1' }).waitFor();
    await p.getByRole('link', { name: '編輯吉他譜' }).click(); await btn(p, '移除').click(); await p.getByText('吉他譜已移除').waitFor();
  });
  await test('匯出 PDF：歌詞和兩份譜、深色模式也是白紙、不含按鈕', async () => {
    await go(p, song(SATHU, 'chords')); await p.getByLabel('吉他譜文字').fill('=== 簡易版 ===\nC = x32010\n# Intro\n| C | G |\n# 主歌\n[C]สวัสดี\n=== 原版 ===\nC#m7 = x46454\n# 主歌\n[C#m7]สวัสดี'); await btn(p, '儲存吉他譜').click(); await p.locator('.bars').waitFor();
    await p.evaluate(() => { window.printed = 0; window.print = () => { window.printed++; }; });
    await btn(p, '原版').click(); await p.getByRole('link', { name: '匯出 PDF' }).click(); await p.locator('.paper', { hasText: 'C#m7' }).waitFor(); await btn(p, '吉他譜：簡易版').click(); await p.locator('.paper .bars').waitFor(); await layout(p, '列印譜');
    await btn(p, '歌詞').click(); eq(await p.locator('.paper .line').count(), 5); eq(await p.title(), 'สาธุ (Sathu) 歌詞'); await btn(p, '拼音').click(); eq(await p.locator('.paper .roman').count(), 0); await btn(p, '拼音').click(); await btn(p, '兩欄省紙').click(); await btn(p, '大字').click(); await layout(p, '列印歌詞');
    await btn(p, '列印或存成 PDF').click(); eq(await p.evaluate(() => window.printed), 1);
    await p.emulateMedia({ media: 'print', colorScheme: 'dark' }); eq(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(255, 255, 255)'); ok(!await btn(p, '列印或存成 PDF').isVisible(), '按鈕會印出來'); ok(!await p.locator('.bar').isVisible(), '標題列會印出來'); await p.emulateMedia({ media: null, colorScheme: 'light' });
    await go(p, song(SATHU)); eq(await p.title(), "Kay's Thai Songbook");
  });
  await test('還沒有教材的歌也能直接加譜', async () => {
    await go(p, song(LIPTA)); await p.getByRole('link', { name: '加入吉他譜' }).click(); await p.getByLabel('吉他譜文字').fill(sheet); await btn(p, '儲存吉他譜').click();
    await p.locator('.bars').waitFor(); eq(await p.locator('.chart .line').count(), 4); await go(p, song(LIPTA)); await p.locator('.lyrics .line').first().waitFor();
  });
}
await test('整個過程沒有 JS 錯誤', async () => eq(problems, []));

await browser.close();
fs.rmSync(tmp, { recursive: true });
const bad = results.filter(([v]) => !v);
console.log(`[${group}] ${results.length - bad.length} 項通過，${bad.length} 項失敗`);
process.exit(bad.length ? 1 : 0);
