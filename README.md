# 請假與加班制度問答機器人（RAG）— Vercel 免費版 + Neon

員工打開網址就能問；管理員在管理頁上傳 PDF 並發佈。

## 頁面

| 網址 | 給誰 | 功能 |
|---|---|---|
| `/` | 員工 | 提問。以 2026 年版為準回答，並主動標出與舊版（2025 FAQ）的差異。不需要金鑰、不需要上傳 |
| `/admin.html` | 管理員 | 填入你自己的 OpenAI／Gemini 金鑰（只存在你的瀏覽器）、上傳 PDF、本機測試、按「發佈」送上線 |
| `/logs.html` | 管理員 | 查看所有搜尋紀錄（員工提問與管理端測試） |

## 資料放哪裡

| 資料 | 位置 |
|---|---|
| 管理員的金鑰（建索引用） | 管理員的瀏覽器 localStorage，不上傳 |
| 文件段落與向量 | 按「發佈」後存進 Neon（pgvector） |
| 員工提問時用的金鑰 | Vercel 環境變數（加密保存，不會傳到瀏覽器） |
| 搜尋紀錄 | Neon 的 `logs` 表，長期保存 |

> 員工提問時，查詢向量與回答都由伺服器產生，所以伺服器端一定要有金鑰。
> 若你要求「金鑰完全不上雲端」，就只能用 `/admin.html` 的本機模式，無法開放給員工。

## 部署（全部免費方案可完成）

1. 把整個資料夾推到 GitHub。
2. Vercel → **Add New → Project** → 匯入 repo，Framework Preset 選 **Other**，Deploy。
3. **連接 Neon**：Project → **Storage** → Marketplace 選 **Neon** → 建立資料庫並連接到此專案。Vercel 會自動加入 `DATABASE_URL`。表格與 pgvector 擴充會在第一次呼叫時自動建立，不用手動下 SQL。
4. **設定環境變數**（Settings → Environment Variables，Production 勾選）：

| 名稱 | 必填 | 說明 |
|---|---|---|
| `ADMIN_TOKEN` | ✅ | 管理員密碼，自己取一串長字串 |
| `OPENAI_API_KEY` | 至少一把 | 員工提問用 |
| `GEMINI_API_KEY` | 至少一把 | 員工提問用／備援 |
| `PRIMARY_PROVIDER` | | `openai`（預設）或 `gemini` |
| `EMPLOYEE_CODE` | 建議 | 員工存取碼；設了之後，員工第一次進入要輸入。沒設＝網址公開，任何人拿到網址都能花你的 API 額度 |
| `RATE_LIMIT_PER_10MIN` | | 每位使用者 10 分鐘最多提問次數，預設 20 |
| `CHUNKS_PER_DOC` | | 每份文件取幾段給模型，預設 3 |
| `OPENAI_CHAT_MODEL` / `GEMINI_CHAT_MODEL` | | 預設 `gpt-4o-mini`／`gemini-2.5-flash` |

   設完後 **Redeploy** 一次。
5. 打開 `/admin.html`：填金鑰與管理 Token → 儲存 → 上傳 PDF → 確認每份文件性質（正式規章／輔助說明）→ **發佈到員工知識庫**。
6. 把 `/`（與存取碼）告訴員工。

## 更新文件

增減文件、更新版本：回到 `/admin.html` 重新上傳、再按發佈。同檔名會整份取代舊版（先上傳完才切換，員工不會遇到空窗）。要下架就在「發佈給員工」清單按刪除。

## 新舊差異怎麼做到的

- 檢索時**每份文件各取前 N 段**（不是全部混在一起排名），確保新舊版本都會被拿到。
- 系統提示要求：結論以最新年份的正式規章為準；若舊文件不同，必須獨立列出【新舊差異】。
- 員工頁面把【新舊差異】用醒目的底色顯示。
- 每份文件的標題段一律附上，模型才看得到版本年份。

## 免費方案的限制（教學用 OK）

- **Vercel Hobby**：限個人非商業用途，教學與課堂示範沒問題；正式在公司上線請改用 Pro。
- **Neon Free**：0.5 GB 儲存，閒置約 5 分鐘會休眠，喚醒時第一次提問會慢約 1 秒。文字紀錄 0.5 GB 可存非常多筆。
- **Gemini 免費版**：有每分鐘次數限制，且內容可能被 Google 用於改進產品。教學用虛構文件沒問題，真實文件請留意。
- OpenAI 請到後台設定用量上限，避免被濫用。

## 專案結構

```
public/index.html   員工頁
public/admin.html   管理頁（金鑰、上傳、測試、發佈）
public/logs.html    搜尋紀錄
api/ask.js          員工提問（向量搜尋 + 備援 + 寫紀錄 + 限流）
api/docs.js         員工頁顯示目前上線文件
api/admin.js        發佈／刪除／改文件性質（ADMIN_TOKEN）
api/log.js          管理端測試紀錄寫入
api/logs.js         讀取紀錄（ADMIN_TOKEN）
api/_db.js          Neon 連線與自動建表
api/_ai.js          伺服器端 OpenAI／Gemini 與系統提示
```
