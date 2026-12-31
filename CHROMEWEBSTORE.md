# 商店上架資料總表 — 分頁整理助手（Chrome Web Store & Microsoft Edge Add-ons）

> Last Updated: 2026-12-31
> Package Version: `1.2.2`（需與 `manifest.json` 一致）

本文件為 **Chrome 線上應用程式商店** 與 **Microsoft Edge 附加元件商店（Partner Center）** 的單一上架參考，所有欄位可直接複製貼上至後台。打包 `.zip` 時此檔案與 `store-assets/`、`PRIVACY.md`、`docs/`、`test/` 都會自動排除。

---

## 一、商店頁面文案（Store Listing）

**Extension Name（名稱，須與 `manifest.json` 一致，上限 75 字元）** [REQUIRED]
```text
分頁整理助手
```

**Short Description（簡短說明，上限 132 字元，目前 56 字）** [REQUIRED]
```text
在側邊欄預覽並整理分頁：去除重複、依網站自動分類並統一舊群組名稱、依筆畫排序並將未分組分頁置於最後群組下方。
```

**Detailed Description（詳細說明，純文字格式，已超過 Edge 250 字元下限，無 Markdown 語法）** [REQUIRED]
```text
在瀏覽器側邊欄安全預覽並一鍵整理大量分頁：自動去除重複分頁、依網站動態分類並統一群組名稱、依繁體中文筆畫順序排列，並將未分組分頁統一移至最後一個群組下方。

主要功能
• 去除重複分頁：預設忽略段落錨點（#）與尾端斜線，保留查詢參數與單頁應用（#/）路由；重複時依序保留已釘選、使用中、播放中、已在群組內與較早開啟的分頁，已釘選分頁永遠不會自動關閉。
• 依網站動態分類：不寫死特定網站清單，自動依主網域（或可切換保留子網域）將同網站分頁歸入單一群組，並支援將所有 *.github.io 集中成 github.io 群組。
• 統一舊群組與拆解混雜群組：自動合併重複的同網站群組、統一調整舊群組名稱，並將混雜在舊群組中的零散他站單頁移出至底部（亦可於設定切換為保留舊混雜群組）。
• 筆畫排序與無交錯版面：整理後依繁體中文筆畫順序排列所有群組、群組內分頁與底部未分組分頁，且未分組分頁一律置於最後一個群組下方，避免與群組交錯。
• 先預覽再執行與復原快照：執行前可逐筆取消勾選或點擊「前往」直接切頁確認；執行後支援復原上次關閉的分頁、解散新建群組並還原舊群組名稱，也可隨時匯出 JSON 清單備份。

使用方式
1. 安裝後建議將「分頁整理助手」釘選在瀏覽器工具列。
2. 點擊工具列圖示，於瀏覽器右側開啟側邊欄並自動掃描目前視窗分頁。
3. 檢視待關閉的重複分頁、預計建立／併入／更名的群組與版面調整摘要，必要時取消勾選個別項目或調整規則設定。
4. 確認無誤後點擊「執行整理」即可完成。

隱私權與本機處理
本擴充功能不收集、不追蹤、不傳輸任何個人資料或瀏覽紀錄。所有分頁掃描、分類運算、偏好設定與復原快照皆僅於使用者本機（chrome.storage.local）執行與儲存，不連線至任何外部伺服器。

權限用途說明
• tabs：讀取開啟中的分頁網址、標題與所屬群組，用於預覽並執行去重、網站分類與排序。
• tabGroups：建立、合併、重新命名、移動排序及收合索引標籤群組。
• sidePanel：在瀏覽器右側顯示分頁整理預覽與操作介面。
• storage：僅於本機儲存使用者的整理偏好設定與最近一次操作的復原快照。

問題回報與支援
如有使用問題或建議，請至 GitHub Issues 回報：https://github.com/AnnihilationWizard/tab-organize/issues

版本 1.2.2 — 支援 Chrome 與 Edge 雙瀏覽器通用介面與側邊欄分頁整理流程。
```

**Category（類別）** [REQUIRED]
- Chrome Web Store：`Productivity`
- Microsoft Edge Add-ons：`Productivity`（生產力）

**Single Purpose（單一用途聲明，審核後台專用，一句精準描述）** [REQUIRED]
- 繁體中文：
  ```text
  在瀏覽器側邊欄預覽並整理開啟中的分頁：去除重複分頁、依網站自動建立與統一索引標籤群組，並依筆畫排序版面。
  ```
- English（建議同時附給國際審核團隊加速理解）：
  ```text
  Previews and organizes open browser tabs in the side panel by removing duplicate URLs, grouping tabs dynamically by website domain, and sorting groups and ungrouped tabs cleanly.
  ```

**Primary Language（主要語言）** [REQUIRED]
- `Chinese (Traditional)`（繁體中文）

---

## 二、圖片與視覺素材（Graphics & Assets）

| 素材項目 | 建議尺寸 | 適用商店 | 狀態 | 檔案位置 |
| --- | --- | --- | --- | --- |
| 擴充套件內建圖示 | `16 / 48 / 128` PNG | 雙商店（包含於 ZIP） | ✅ Ready | `icons/icon-16.png`、`icons/icon-48.png`、`icons/icon-128.png` |
| Chrome 商店圖示 [REQUIRED] | `128×128` PNG | Chrome Web Store | ✅ Ready | `icons/icon-128.png` |
| Edge 商店 Logo [REQUIRED] | `300×300` PNG | Edge Add-ons | ✅ Ready | `store-assets/icon-300.png` |
| 小宣傳圖磚 [RECOMMENDED] | `440×280` PNG | Chrome Web Store / Edge | ✅ Ready | `store-assets/promo-small-440x280.png` |
| 大宣傳圖磚 [OPTIONAL] | `1400×560` PNG | Chrome Web Store / Edge | ✅ Ready | `store-assets/promo-large-1400x560.png` |
| 實機截圖 1 [REQUIRED] | `1280×800` PNG | 雙商店共用 | ⬜ 待擷取 | `store-assets/screenshot-1.png` |
| 實機截圖 2 [RECOMMENDED] | `1280×800` PNG | 雙商店共用 | ⬜ 待擷取 | `store-assets/screenshot-2.png` |

### 實機截圖拍攝建議（重要：避開個人資料！）
1. 請先開一個乾淨的**無痕／測試視窗**（或新設定檔），只開啟公開示範網頁（例如 3 個 `github.com` 公開 repo（含 1 個重複）、2 個 `developer.mozilla.org`、2 個 `wikipedia.org`、2 個單頁網站），**避免截到個人 Gmail、學校／公司內部系統或登入帳號**。
2. 將瀏覽器視窗調整為接近 `1280×800`（或截圖後裁切為精確 `1280×800` PNG）。
3. **截圖 1（整理前預覽）**：開啟右側「分頁整理助手」側邊欄，展示「1. 去除重複分頁」、「2. 網站群組」與「3. 筆畫排序與版面調整」的完整預覽畫面。
4. **截圖 2（整理後結果）**：按下「執行整理」後，展示左／上方已收合且依網站分好組的整齊分頁列，以及側邊欄完成提示與復原按鈕。

---

## 三、權限用途說明（Permissions Justification）

> 上架表單會為每一個權限顯示獨立輸入框，可直接複製下方中／英文說明。

| Permission | Type | 繁體中文說明 | English Justification |
| --- | --- | --- | --- |
| `tabs` | permissions | 讀取目前視窗（或所有一般視窗）的分頁網址、標題、釘選狀態、使用中狀態與所屬群組，以便在側邊欄預覽並於使用者確認後關閉重複分頁、將分頁歸類至網站群組及依標題筆畫排序移動位置。 | Reads URLs, titles, pinned/active states, and group IDs of open tabs so the user can preview duplicate tabs and website categories in the side panel, then close selected duplicates, group tabs by site, and reorder tabs upon explicit confirmation. |
| `tabGroups` | permissions | 讀取既有索引標籤群組的標題與顏色以辨識重複或舊群組，並於使用者確認整理後建立新群組、統一調整舊群組名稱、依筆畫移動群組順序及收合非使用中群組。 | Queries existing tab groups to detect duplicates and old group names, and creates, renames, reorders, and collapses tab groups when the user triggers organization. |
| `sidePanel` | permissions | 在瀏覽器右側開啟常駐側邊欄介面，讓使用者瀏覽大量分頁預覽清單、勾選微調規則並點擊「前往」即時檢視對應分頁。 | Opens and displays the organizer preview and controls in the browser's native side panel so users with many tabs can inspect and adjust changes side by side. |
| `storage` | permissions | 僅使用本機 `chrome.storage.local` 儲存使用者的整理規則偏好設定，以及最近一次執行前的復原快照（關閉分頁網址、新建與更名群組紀錄），不透過 `storage.sync` 同步也不上傳外部伺服器。 | Uses `chrome.storage.local` strictly on-device to persist user organizer preferences and the most recent undo snapshot (closed tab URLs and group change records). No data is synced or transmitted off-device. |

*(無宣告任何 `host_permissions`、無遠端程式碼、無內容腳本注入。)*

---

## 四、隱私權與資料揭露（Privacy & Data Use）

### 資料收集宣告（對應 Chrome Web Store Privacy Practices 與 Edge Partner Center Privacy）

- **Does the extension collect user data?**：**No（不收集任何使用者資料）**
- **Remote code（是否使用遠端程式碼）**：**No（所有 JS 皆完整打包於擴充功能內）**
- **Off-device transmission（是否傳送資料至外部伺服器）**：**No（無任何 `fetch` / `XMLHttpRequest` / WebSocket / `chrome.storage.sync` / 第三方分析工具）**

| Data Type | Collected? | Transmitted Off-Device? | Shared with Third Parties? |
| --- | --- | --- | --- |
| Personally identifiable info | No | No | No |
| Health info | No | No | No |
| Financial info | No | No | No |
| Authentication info | No | No | No |
| Personal communications | No | No | No |
| Location | No | No | No |
| Web history | No（僅在側邊欄即時讀取目前開啟分頁於本機運算，不收集亦不上傳） | No | No |
| User activity | No | No | No |
| Website content | No（無讀取網頁 DOM／內容權限） | No | No |

### Data Use Certification（Chrome Web Store 三項切結全勾選）
- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

### 隱私權政策網址（Privacy Policy URL）
- **GitHub Pages 公開網址**：`https://annihilationwizard.github.io/tab-organize/privacy.html`
- 已在專案準備好中英雙語版本：
  - 靜態網頁版：[docs/privacy.html](docs/privacy.html)（於 GitHub repo 的 **Settings → Pages** 選擇 `main` 分支 `/docs` 目錄啟用後即生效）
  - Markdown 版：[PRIVACY.md](PRIVACY.md)（備用版本）
- **送審前請確認已在 GitHub 啟用 Pages，並以無痕視窗開啟上述網址確認可正常載入（非 404、免登入）。**

---

## 五、發行與開發者資訊

- **Visibility（可見性）**：`Public`（公開）
- **Regions（發行地區）**：`All regions`（所有地區）
- **Pricing（定價）**：`Free`（免費）
- **Publisher Name（發行者名稱）**：`AnnihilationWizard`
- **Contact Email（Chrome 商店公開聯絡信箱）**：僅於 Chrome Web Store 開發者後台填寫（建議使用開發者專用信箱，不寫入公開儲存庫）
- **Support URL（支援網址）**：`https://github.com/AnnihilationWizard/tab-organize/issues`
- **Homepage URL（專案首頁）**：`https://github.com/AnnihilationWizard/tab-organize`

---

## 六、打包與送審步驟

### 1. 產生純淨上架 ZIP（已排除測試、文件、圖片素材）
```powershell
cd tab-organize
npm run test
npm run package
```
產出檔案：`dist/tab-organize-v1.2.2.zip`（採標準 POSIX `/` 路徑分隔符，Chrome 與 Edge 雙商店皆可直接上傳）。

### 2. 上架到 Chrome Web Store
1. 前往 [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) 註冊開發者帳號（一次性 US$5）並完成聯絡信箱驗證。
2. 點擊 **New Item** → 上傳 `dist/tab-organize-v1.2.2.zip`。
3. 依本文件填入 **Store listing**（說明、分類、語言、上傳 `icons/icon-128.png`、截圖 `1280×800` 與 `store-assets/promo-small-440x280.png`）。
4. 填入 **Privacy** 分頁（單一用途、4 項權限說明、不收集資料與三項切結、填入公開隱私權政策網址）。
5. 檢查無誤後點 **Submit for review**。

### 3. 上架到 Microsoft Edge Add-ons
1. 使用個人 Microsoft 帳號前往 [Microsoft Partner Center — Microsoft Edge](https://partner.microsoft.com/dashboard/microsoftedge/overview) 完成免費開發者註冊。
2. 點擊 **Create new extension** → 上傳同一個 `dist/tab-organize-v1.2.2.zip`。
3. 在 **Store listings** 新增 `Chinese (Traditional)` 語系，填入名稱、簡短／詳細說明，上傳 `store-assets/icon-300.png`（`300×300` Logo）與 `1280×800` 截圖。
4. 在 **Properties / Privacy / Notes for certification** 填入類別、隱私權政策網址、單一用途與 4 項權限說明（註明所有資料皆在本機處理）。
5. 點擊 **Publish** 提交審核。

---

## 七、版本歷史（Version History）

| Version | Date | Changes | Status |
| --- | --- | --- | --- |
| 1.2.2 | 2026-12-31 | 通用命名與 Chrome／Edge 雙瀏覽器上架打包準備 | Draft |
| 1.2.1 | 2026-12-30 | 將多個 `*.github.io` 集中為單一 `github.io` 群組 | Local |
| 1.2.0 | 2026-12-30 | 預設全面依網站重整拆開混雜舊群組，新增移出舊群組預覽 | Local |
| 1.1.1 | 2026-12-30 | 修正同網站重複舊群組自動合併 | Local |
| 1.1.0 | 2026-12-30 | 新增繁體中文筆畫排序、舊群組更名與未分組移至最後群組下方 | Local |
| 1.0.0 | 2026-12-30 | 初版側邊欄去重、動態網站分類與復原快照 | Local |
