# 高科 iAI 模型與上下限核對

核對日期：2026-12-28（Asia/Taipei）

官方公開模型資料：<https://www.iai.nkust.edu.tw/iaibackend/api/admin/models>

---

## 高科 iAI 平台最新模型清單與預設分工

以下清單依據高科 iAI 平台最新公告之模型別名、真實模型、類型與上下文長度核對：

| 模型別名 | 真實模型 | 類型 | 上下文長度 | 本工具用途與篩選狀態 |
| --- | --- | --- | ---: | --- |
| `Asr` | `whisper` | 語音處理 (ASR & TTS) | `448` | ✅ **語音轉錄專用**（不列入 LLM 選單） |
| `Furen-std` | `nemotron-3-super-120b` | 大型語言模型 (LLM) | `262,144` | ✅ **階段二「生成完整講義」預設主力模型** |
| `Furen-large` | `nemotron-3-super-120b` | 大型語言模型 (LLM) | `1,048,576` | ✅ 筆記整理 LLM（1M 超長上下文） |
| `Furen-omni` | `nemotron-omni-30b` | 大型語言模型 (LLM) | `262,144` | ✅ **前導取樣與階段一「逐字稿清理」預設快速模型** |
| `Furen-coder` | `nemotron-3-super-120b` | 大型語言模型 (LLM) | `1,048,576` | ✅ 筆記整理 LLM（程式／技術課程，1M 上下文） |
| `Furen-agent` | `nemotron-labs-cascade-3-30b` | 大型語言模型 (LLM) | `1,048,576` | ✅ 筆記整理 LLM（1M 上下文） |
| `Furen-max` | `inkling-2-small` | 大型語言模型 (LLM) | `131,072` | ✅ 筆記整理 LLM |
| `Nkust` | `Nkust` | 大型語言模型 (LLM) | `131,072` | ✅ 筆記整理 LLM（高科校內專屬模型） |
| `Speaker` | `s2-pro` | 語音處理 (ASR & TTS) | `16,384` | ❌ 已自動排除（語音合成模型） |
| `Embedding` | `bge-m3-embedding` | 向量資料處理 (Embedding) | `8,192` | ❌ 已自動排除（向量模型） |
| `Furen-reranker` | `reranker` | 重排序模型 | `-` | ❌ 已自動排除（檢索重排模型） |
| `Pic-large` | `flux2-klein` | 圖像生成 (生圖) | `-` | ❌ 已自動排除（生圖模型） |
| `Pic-small` | `z-image` | 圖像生成 (生圖) | `-` | ❌ 已自動排除（生圖模型） |

---

## 呼叫分工與篩選機制

- **語音轉錄階段**：固定呼叫高科 iAI 平台之 `Asr`（底層 `whisper`，上下文 `448`），由本機／伺服器 `ffmpeg` 自動分段轉為單聲道 16 kHz MP3 後送出。
- **前導取樣與階段一逐字稿清理**：預設使用快速模型 **`Furen-omni`**（`nemotron-omni-30b`，上下文 `262,144`），負責第 1 段學科領域／術語取樣與分段並行繁體標點修復。
- **階段二完整講義生成**：預設使用主力模型 **`Furen-std`**（`nemotron-3-super-120b`，上下文 `262,144`），使用者亦可於步驟 3 切換 `Furen-large`、`Furen-omni`、`Furen-coder`、`Furen-agent`、`Furen-max` 或 `Nkust`。
- **非對話模型自動排除**：Web 端（`lib/iai-models.ts`）與桌面 Rust 端（`src-tauri/src/bridge.rs`）共用一致的篩選規則，自動排除 `Asr`、`Speaker`、`Embedding`、`Furen-reranker`、`Pic-large`、`Pic-small`，確保不會出現在筆記整理 LLM 選單中。
- **關閉思考模式**：前端與雙端橋接器皆預設傳送 `chat_template_kwargs: { enable_thinking: false }` 與 `temperature: 0.1`，避免冗長思考耗時與干擾輸出。

---

## 歷史實機盲測摘要（34 分鐘真實課堂逐字稿）

| 模型別名 | 實機耗時 | 輸出 Tokens | 實機表現與選用建議 |
| --- | ---: | ---: | --- |
| **`Furen-std`** 🏆 | **34.9 s** | `3,750` | **階段二預設主力**：結構最乾淨、零亂碼、速度與成本效益最佳 |
| **`Furen-omni`** ⚡ | **12.0 s** | `2,289` | **前導取樣與階段一預設快速模型**：回應最快、適合逐字稿快速校對 |
| **`Furen-coder`** | 40.4 s | `4,608` | 支援 1M 上下文，適合程式碼密集課程 |
| **`Furen-large`** | 53.1 s | `5,940` | 支援 1M 超長上下文，適合超長堂課 |
| **`Furen-agent`** | — | — | 新增支援 1M 上下文之 `nemotron-labs-cascade-3-30b` |
| **`Nkust`** | 14.7 s | `1,242` | 校內專屬語言模型（131K 上下文） |
