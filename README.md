# Kay's Thai Songbook

私人泰語歌庫。歌曲、教材、收藏、進度和音訊都存在你自己的瀏覽器（IndexedDB），不用登入，也沒有後端。

## 啟動

需要 Node.js 22 以上。在這個資料夾執行：

```bash
npm install
```

```bash
npm run dev
```

打開終端機顯示的網址，通常是 http://localhost:5173 。第一次打開會自動載入 47 首歌曲和 `private/` 裡的三份教材。

### 用手機測試

手機和電腦連同一個你信任的 Wi-Fi，執行：

```bash
npm run dev:phone
```

用手機打開 `Network` 那一行的網址。這段期間，同一個 Wi-Fi 裡的人也能打開這個網站、讀到 `private/` 的教材，所以只在家裡用，測完按 Ctrl+C 關掉。

手機和電腦的資料是分開的。要搬資料，到「設定與備份」匯出，再到另一台匯入。網址（包括連接埠）變了，瀏覽器會當成另一個網站，看不到原本的資料。

## 跟唱來源

每首歌可以加 YouTube 影片連結，或匯入音訊檔。時間碼依影片或音訊檔分開保存。YouTube 影片用官方內嵌播放器，要從 `http://localhost` 這類網址開啟才能播，直接打開 HTML 檔不行。只有打開加了影片的歌曲時，才會連到 YouTube。

## 吉他譜

歌曲頁按「吉他譜」。第一次會看到編輯畫面，可以選譜的文字檔，或直接在歌詞裡打和弦：

```text
Key: G
Capo: 2

# Intro
| G | D | Em | C |

# 主歌
[G]สวัส[D]ดี
```

- 一個檔案可以放好幾份譜，每份前面加 `=== 簡易版 ===`，畫面上會有按鈕切換。
- 指法寫 `C = x32010`（第 6 弦到第 1 弦），備註用 `> ` 開頭，還不知道的和弦打 `[?]`。
- 和弦也可以寫在歌詞的上一行；ChordPro 檔和六線譜都讀得懂。
- 歌詞會自動對到教材的行。對不上的句子會列出來，並照譜上的文字顯示。
- 譜和教材一起存在瀏覽器裡，也會進備份。含歌詞的譜屬於私人資料，不要放進這個 repository。

## 檔案

| 路徑 | 內容 |
|---|---|
| `data/catalog.seed.json` | Appendix A，公開的歌曲資料 |
| `private/` | 私人教材與開發指令原稿，已被 `.gitignore` 排除 |
| `src/domain/` | 規則：分類、搜尋、教材格式、時間碼、匯入匯出 |
| `src/store/` | IndexedDB、播放器、顯示設定 |
| `src/pages/`、`src/components/` | 畫面 |
| `tests/` | 單元測試與瀏覽器測試 |

## 私人資料

- `npm run build` 產生的 `dist/` 只有公開的歌曲資料，沒有教材。瀏覽器測試會檢查這件事。
- `npm run build:single` 會把教材嵌進一個 HTML，輸出到 `private/preview/`。這個檔案不要公開。
- 備份 JSON 含有教材，也不要公開。

## 測試

```bash
npm test
```

```bash
npm run test:e2e
```

瀏覽器測試需要 Playwright 和它的 Chromium，沒有列在專案相依套件裡。測試音訊是程式產生的單音，不含歌曲。
