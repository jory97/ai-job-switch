# 案子開關

給接案工作者的 AI 訂閱排程工具。填入正在付費的 AI 服務和接下來的案子，就會算出哪天取消、哪天再開，以及少付多少月費。

- 純 HTML、CSS、JavaScript，沒有後端，也不用安裝套件。
- 使用者填的資料只存在自己的瀏覽器，不會上傳。
- 全部用固定規則計算，沒有呼叫 AI。

## 在本機執行

直接用瀏覽器打開 `prototype/index.html`。

```
node --test prototype/plan.test.js   # 計算規則
node prototype/build.js              # 合併成 _site/index.html
pip install playwright
python tests/browser.py              # 用瀏覽器走完整流程，電腦、平板、手機尺寸
```

`tests/browser.py` 預設使用電腦上的 Edge，畫面存到 `tests/shots/`。

## 修改與上線

推到 `main` 後，GitHub Actions 會自動跑全部測試，通過才更新網站。測試沒過時，線上維持原本的版本。
想先測試不上線，就開分支發 pull request。

| 要改什麼 | 檔案 |
|---|---|
| 服務清單、取消規則、官方連結 | `prototype/services.js` |
| 日期與金額計算 | `prototype/plan.js` |
| 畫面與操作 | `prototype/app.js`、`index.html`、`style.css` |

改版時不要更動 `localStorage` 的名稱 `job-switch-2`，否則試用者填過的資料會讀不到。

## 說明

這個工具和各 AI 服務的公司無關，也不會替使用者訂閱或取消。logo 與商標屬於各公司。
