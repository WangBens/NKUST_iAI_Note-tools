# 更新紀錄 Changelog

每次發布新版前，在最上方新增一節，標題格式 `## vX.Y.Z`，release 說明會自動帶入該節內容。

## v1.3.3

- 安全性強化：CI workflow 改以 `env:` 傳遞 Release Tag（避免 shell 注入）、錨定 `CHANGELOG.md` 擷取比對（防止 `v1.3.2` 誤命中 `v1.3.20`），並於缺少 Android 正式簽章 Secrets 時直接中止建置
- 打包體積精簡：移除 `package.json` 中未實際建置的 macOS `x64` 目標，並將 CLI 工具 `shadcn` 移至 `devDependencies` 減少 `app.asar` 體積
- 結果頁目錄修復與折疊優化：改用 Markdown AST 與標題文字對齊錨點 ID（避免特殊格式標題跳錯段落），長筆記目錄新增最大高度限制與展開／收合切換按鈕
- 短錄音防擴寫強化：短逐字稿加入嚴格防延伸指令，降低補造未提及公式、單位換算與自創考題的情況
- 中英文 README 擴充完整必備環境安裝指南與 6 步驟操作教學

## v1.3.2

- Android 改用固定簽章（GitHub Secrets），之後版本可直接覆蓋升級
- 處理進度加上預估時間提示
- 筆記結果頁新增目錄，方便跳讀長筆記
- 中英文使用說明同步更新

## v1.3.1

- 自動更新器下載後驗證 SHA-256，隨附 SHA256SUMS.txt
- Android WebView 安全性強化
- 檔案大小上限文案統一為 100 MB
- 移除未使用依賴，安裝包變小
