import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import {
  summarizeDirectStudyNotes,
  DIRECT_HANDOUT_SYSTEM_PROMPT,
  DIRECT_NOTES_VERSION,
  MAX_DIRECT_TRANSCRIPT_CHARS,
} from '../lib/direct-study.ts';
import { LEARNING_NOTES_INSTRUCTION } from '../lib/learning-instruction.ts';
import {
  correctStudyTranscript,
  TERMINOLOGY_SYSTEM_PROMPT,
} from '../lib/study-notes.ts';
import {
  buildAsrInitialPrompt,
  normalizeTranscriptPunctuation,
} from '../lib/study-text.ts';
import {
  hasCompleteStudyNotes,
  composeCompleteNotes,
} from '../lib/generic-study.ts';
import {
  buildMarkdown,
  assertNotesMath,
  assertReadableNotes,
  enforceSourceGrounding,
  stripEmptyAndFillerSections,
} from '../lib/iai-workflow.ts';
import {
  DEFAULT_FAST_MODEL,
  DEFAULT_SUMMARY_MODEL,
  LLM_MODELS,
  filterSelectableLlmModels,
  isNonChatModelId,
  resolveStage1Model,
} from '../lib/iai-models.ts';
import { toTraditionalStudyText } from '../lib/study-text.ts';

const SAMPLE_LECTURES = [
  {
    name: '嵌入式系統（旗標、8051 中斷與 STM32 Datasheet）',
    filename: '2026-11-19嵌入式1.m4a',
    transcript: [
      '今天我們講嵌入式系統的旗標 Flag，它就是暫存器裡面的單一位元，用來表示硬體狀態，例如溢位或進位。旗標分為軟體清除與硬體清除兩種方式。',
      '標準的 8051 有六個中斷來源、五個中斷向量與兩種優先權等級。中斷向量就是 CPU 被中斷觸發時跳去抓中斷服務常式 ISR 的記憶體入口位置。',
      '另外補充電力線傳輸 Powerline Communication，透過一百一、兩百多伏特的既有電力線傳資料，但容易受冷氣或馬達干擾；以及工廠自動化常用的可程式邏輯控制器 PLC。',
      '開源硬體像 Linux、Arduino、RISC-V 的精神是把電路圖、PCB layout 與模擬結果全部公開，能當場 Demo 驗證才是真工程。',
      '最後查詢 STM32F103 的 Datasheet 與方塊圖 Block Diagram 時，重點是看記憶體、時脈、工作電壓與 GPIO、Timer、UART 等週邊資源，實務開發週邊驅動比 CPU 內部架構更重要。',
    ].join('\n'),
    modelReply: `<think>讓我先分析這份逐字稿...</think>
## 這堂課在講什麼

本堂課從微控制器的旗標機制出發，依序介紹 8051 中斷結構、電力線通訊與 PLC，接著探討開源硬體的實證驗證精神，最後說明如何透過 STM32F103 Datasheet 查詢硬體規格與週邊資源。

**核心主線：掌握旗標與中斷的底層運作原理，並以可驗證的開源思維與週邊驅動能力作為嵌入式系統開發的核心。**

### 建議閱讀順序

1. 先理解旗標的設定、軟體清除與硬體清除差異。
2. 掌握 8051 六個中斷來源、五個中斷向量與兩種優先權等級。
3. 了解開源硬體驗證原則與 Datasheet 查詢重點。

### 核心主軸

- **旗標 Flag**：暫存器中的單一位元，用以表示運算或硬體狀態。
- **8051 中斷架構**：6 個中斷來源、5 個中斷向量、2 種優先權等級。
- **工程驗證原則**：設計資源公開且能當場 Demo 重現。

## 核心專有名詞對照表

| 中文 | 英文 | 白話說明 |
| --- | --- | --- |
| 旗標 | Flag | 暫存器中用來指示硬體狀態的單一位元 |
| 中斷向量 | Interrupt Vector | CPU 響應中斷時跳轉執行 ISR 的記憶體入口位址 |
| 可程式邏輯控制器 | Programmable Logic Controller (PLC) | 工業自動化常用的可程式控制系統 |
| 阿坪公司（假設名稱） | Aping Corp (phonetic guess) | 無法查證實體 |

## 旗標與 8051 中斷架構

旗標 Flag 是微控制器暫存器中的單一位元，用來即時反映溢位或進位等狀態。程式可透過軟體清除，或由硬體依條件自動復位。

- **6 個中斷來源、5 個中斷向量**：標準 8051 的中斷事件分派架構。
- **2 種優先權等級**：決定多個中斷同時發生時的先後順序。
- **電力線通訊**：利用既有 110V 或 200V 電力線傳輸資料（50/60Hz 交流電）。

## STM32F103 Datasheet 查詢與週邊驅動

查詢 STM32F103C8T6 的 Datasheet 時，應透過方塊圖 Block Diagram 了解核心與週邊配置。

- **Flash 記憶體**：64KB~128KB（存放程式碼）。
- **SRAM**：20KB（存放變數與堆疊）。
- **工作電壓與頻率**：2.0V~3.6V，最高 72MHz。
- **老師特別提醒**：實務開發重心在於 GPIO、Timer、UART 等週邊驅動，而非僅研究 CPU 內部架構。

## 總整理表

| 主題 | 內容 | 使用時機 |
| --- | --- | --- |
| 旗標 Flag | 單一位元表示硬體狀態，分軟硬體清除 | 判斷運算結果或週邊事件時 |
| 8051 中斷架構 | 6 來源、5 向量、2 優先權等級 | 設計即時硬體事件響應時 |
| Datasheet 查詢 | 檢視記憶體、時脈、電壓與週邊方塊圖 | 晶片選型與系統整合開發時 |

## 常見失分點與迷思

1. **將中斷向量誤認為數學幾何向量。** 中斷向量是指 CPU 跳轉執行 ISR 的記憶體入口位址。
2. **只專注於 CPU 內部架構而忽略週邊 I/O。** 實務開發中大部分工作集中在 GPIO、Timer 與通訊介面設定。

## 老師可能會考的考題

### 觀念題

**題目：** 請說明標準 8051 的中斷架構組成與中斷向量的意義。
- **作答要點：** 包含 6 個中斷來源、5 個中斷向量與 2 種優先權等級；中斷向量代表 CPU 跳轉執行 ISR 的記憶體位置。

**題目：** 請列出 STM32F103C8T6 的關鍵規格（Flash、SRAM、工作電壓、最高頻率）。
- **作答要點：** Flash 64KB~128KB、SRAM 20KB、工作電壓 2.0V~3.6V、最高頻率 72MHz。

## 考前自我檢查

- 我能區分旗標的軟體清除與硬體清除機制。
- 我能說出 8051 的中斷來源、向量與優先權結構。
- 我能說明開源硬體為何強調公開資料與現場 Demo。
- 我能透過 Datasheet 方塊圖查詢微控制器的記憶體與週邊配置。`,
  },
  {
    name: '工程數學（一階正合微分方程）',
    filename: '2026-09-15_工程數學.m4a',
    transcript: [
      '這節工程數學講一階正合微分方程 Exact Differential Equation，標準形式寫作 M(x,y)dx + N(x,y)dy = 0。',
      '如果在開單連通區域 D 上 M 與 N 具有連續一階偏導數，那這個方程為正合的充分必要條件就是 ∂M/∂y = ∂N/∂x。',
      '老師特別提醒，考試很常考先檢驗正合條件，再對 M 對 x 積分求勢函數 f(x,y)，記得積分常數要寫成 y 的函數 g(y)，最後對 y 偏微分比對 N 求出 g(y)。',
      '例題：解 (2xy + 3)dx + (x^2 - 1)dy = 0。檢查 ∂M/∂y = 2x，∂N/∂x = 2x，兩者相等所以是正合方程，積分得 f(x,y) = x^2 y + 3x - y = C。',
    ].join('\n'),
    modelReply: `## 這堂課在講什麼

本堂課介紹一階正合微分方程的標準形式、判別準則以及透過勢函數求解的完整步驟，並以具體例題示範檢驗與積分流程。

**核心主線：先驗證偏導數相等的正合條件，再透過偏積分與待定函數求出隱式通解 $f(x,y)=C$。**

### 建議閱讀順序

1. 熟記正合微分方程的標準式與判別條件。
2. 掌握偏積分搭配待定函數 $g(y)$ 的求解步驟。
3. 跟著課堂例題完整演練一次。

### 核心主軸

$$
M(x,y)\,dx + N(x,y)\,dy = 0
$$

$$
\\frac{\\partial M}{\\partial y} = \\frac{\\partial N}{\\partial x}
$$

## 核心專有名詞對照表

| 中文 | 英文 | 白話說明 |
| --- | --- | --- |
| 正合微分方程 | Exact Differential Equation | 左式恰好為某個雙變數勢函數全微分的微分方程 |
| 勢函數 | Potential Function | 滿足 $df = M\\,dx + N\\,dy$ 的雙變數函數 $f(x,y)$ |

## 正合條件與求解步驟

在開單連通區域 $D$ 上，若 $M(x,y)$ 與 $N(x,y)$ 具有連續一階偏導數，則方程為正合的充要條件為 $\\frac{\\partial M}{\\partial y} = \\frac{\\partial N}{\\partial x}$。

- **步驟一**：計算 $\\frac{\\partial M}{\\partial y}$ 與 $\\frac{\\partial N}{\\partial x}$ 確認相等。
- **步驟二**：將 $M(x,y)$ 對 $x$ 偏積分，並加上僅與 $y$ 有關的函數 $g(y)$。
- **步驟三**：對結果取 $y$ 偏導並令其等於 $N(x,y)$，解出 $g(y)$。
- **老師特別提醒**：對 $x$ 偏積分後的積分常數必須寫成 $g(y)$，不可只寫常數 $C$。

### 課堂例題

求解 $(2xy + 3)\\,dx + (x^2 - 1)\\,dy = 0$：

$$
\\begin{aligned}
\\frac{\\partial M}{\\partial y} &= 2x, \\quad \\frac{\\partial N}{\\partial x} = 2x \\\\
f(x,y) &= \\int (2xy + 3)\\,dx = x^2 y + 3x + g(y) \\\\
\\frac{\\partial f}{\\partial y} &= x^2 + g'(y) = x^2 - 1 \\implies g(y) = -y \\\\
x^2 y + 3x - y &= C
\\end{aligned}
$$

## 總整理表

| 主題 | 內容 | 使用時機 |
| --- | --- | --- |
| 正合判別式 | $\\frac{\\partial M}{\\partial y} = \\frac{\\partial N}{\\partial x}$ | 判斷是否可直接用勢函數求解時 |
| 偏積分求勢函數 | $f(x,y) = \\int M\\,dx + g(y)$ | 確認為正合方程後求解通解時 |

## 常見失分點與迷思

1. **偏積分常數誤寫為純常數 $C$。** 對 $x$ 積分時 $y$ 視為常數，因此必須加上 $g(y)$ 而非純常數。

## 老師可能會考的考題

### 計算/實作題

**題目：** 檢驗 $(2xy + 3)\\,dx + (x^2 - 1)\\,dy = 0$ 是否為正合微分方程並求通解。
- **作答要點：** 先證 $\\frac{\\partial M}{\\partial y} = \\frac{\\partial N}{\\partial x} = 2x$，再積分求得 $x^2 y + 3x - y = C$。

## 考前自我檢查

- 我能正確寫出正合微分方程的判別條件。
- 我能完整執行偏積分並求出待定函數 $g(y)$。`,
  },
];

test('single-shot direct whole-transcript mode produces one cohesive zero-hallucination handout in 1 call and caches resume', async () => {
  for (const sample of SAMPLE_LECTURES) {
    const cache = {
      signature: sample.filename,
      drafts: [],
      parts: [],
      merges: {},
    };
    let calls = 0;
    let receivedMaxTokens = 0;
    const chat = async (messages, maxTokens) => {
      calls++;
      receivedMaxTokens = maxTokens ?? 0;
      assert.equal(messages.length, 2);
      assert.match(messages[0].content, /忠實保留數據與課程資訊/);
      assert.ok(messages[1].content.includes(sample.transcript));
      return sample.modelReply;
    };

    const notes = await summarizeDirectStudyNotes(
      sample.transcript,
      chat,
      cache,
      {
        rawText: sample.transcript,
        filename: sample.filename,
      },
    );
    assert.equal(calls, 1, `Expected exactly 1 LLM call for ${sample.name}`);
    assert.equal(receivedMaxTokens, 16_384);
    assert.equal(cache.finalNotes?.key, DIRECT_NOTES_VERSION);
    assert.equal(hasCompleteStudyNotes(cache), true);
    assert.equal(composeCompleteNotes(cache), notes);

    // Second call with same cache consumes 0 LLM calls
    const resumed = await summarizeDirectStudyNotes(
      sample.transcript,
      chat,
      cache,
      {
        rawText: sample.transcript,
      },
    );
    assert.equal(calls, 1);
    assert.equal(resumed, notes);

    const md = buildMarkdown({
      filename: sample.filename,
      transcript: sample.transcript,
      notes,
      model: 'Furen-std',
      generatedAt: '2026-11-22',
    });
    assertReadableNotes(md);
    await assertNotesMath(md);

    // Exactly ONE `## 這堂課在講什麼` and NO <think> leak
    assert.equal((md.match(/^## 這堂課在講什麼$/gm) ?? []).length, 1);
    assert.doesNotMatch(md, /<think>|<\/think>/);

    if (sample.filename.includes('嵌入式')) {
      // Hallucinated specs & hypothetical entities stripped
      assert.doesNotMatch(
        md,
        /64KB|128KB|20KB|72MHz|2\.0V|3\.6V|50\/60Hz|C8T6|阿坪公司|Aping Corp|phonetic guess/,
      );
      // Grounded facts preserved
      assert.match(md, /8051/);
      assert.match(md, /110V/);
      assert.match(md, /200V/);
      assert.match(md, /STM32F103/);
    } else {
      assert.match(md, /\\frac\{\\partial M\}\{\\partial y\}/);
      assert.match(md, /x\^2 y \+ 3x - y/);
    }
  }
});

test('local bridge enforces enable_thinking: false by default on /v1/chat/completions', async () => {
  let capturedBody = null;
  const upstream = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      capturedBody = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: '## 這堂課在講什麼\n\n測試回應。' },
            },
          ],
        }),
      );
    });
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = upstream.address().port;
  const bridgePort = 43950 + Math.floor(Math.random() * 500);
  const bridge = spawn(process.execPath, ['local/iai-bridge.mjs'], {
    env: {
      ...process.env,
      IAI_BRIDGE_PORT: String(bridgePort),
      IAI_CHAT_URL: `http://127.0.0.1:${upstreamPort}/v1/chat/completions`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('bridge start timeout')),
        5000,
      );
      bridge.stdout.on('data', (chunk) => {
        if (chunk.toString('utf8').includes('listening')) {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    const res = await fetch(
      `http://127.0.0.1:${bridgePort}/v1/chat/completions`,
      {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:3000',
          Authorization: 'Bearer test-key',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'Furen-std',
          messages: [{ role: 'user', content: 'hi' }],
        }),
      },
    );
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /測試回應/);
    assert.deepEqual(capturedBody?.chat_template_kwargs, {
      enable_thinking: false,
    });
  } finally {
    bridge.kill();
    upstream.close();
  }
});

test('extraordinarily long transcripts (> 60,000 chars) split into large parts plus 1 final merge call', async () => {
  const unit =
    '這是一段模擬長課堂的逐字稿內容，講解線性代數的矩陣特徵值與特徵向量定義 Av = λv。\n';
  const hugeTranscript = unit.repeat(
    Math.ceil((MAX_DIRECT_TRANSCRIPT_CHARS + 5000) / unit.length),
  );
  const cache = { signature: 'huge', drafts: [], parts: [], merges: {} };
  let calls = 0;
  const chat = async (messages) => {
    calls++;
    return `## 這堂課在講什麼\n\n本段說明矩陣特徵值 $Av = \\lambda v$（呼叫 ${calls}）。`;
  };
  const notes = await summarizeDirectStudyNotes(hugeTranscript, chat, cache);
  assert.equal(calls, 3); // 2 large parts + 1 final merge
  assert.match(notes, /呼叫 3/);
  assert.equal(hasCompleteStudyNotes(cache), true);
});

test('direct mode separates <system_rules> and <lecture_transcript> and safely recovers malformed LaTeX without pausing export', async () => {
  const transcript =
    '這堂工程數學課講一階正合微分方程 M(x,y)dx + N(x,y)dy = 0，滿足 ∂M/∂y = ∂N/∂x 時可求勢函數 f(x,y) = C。';
  const cache = {
    signature: 'latex-recovery',
    drafts: [],
    parts: [],
    merges: {},
  };
  const brokenLatexReply = [
    '## 這堂課在講什麼',
    '本堂課說明正合微分方程的判別與求解。',
    '### 核心主軸',
    '- 合法公式：$\\frac{\\partial M}{\\partial y} = \\frac{\\partial N}{\\partial x}$',
    '- 破損空格反斜線公式：$\\ frac{a}{b}$',
    '- 未閉合大括號公式：$\\frac{1}{2$',
    '',
    '## 正合條件與推導',
    '$$',
    '\\begin{aligned}',
    'M(x,y)\\,dx + N(x,y)\\,dy &= 0 \\\\',
    'f(x,y) &= C',
    '\\end{aligned}',
    '$$',
    '',
    '$$',
    '\\unknownBrokenMacro{123',
    '$$',
  ].join('\n');

  let seenSystem = '';
  let seenUser = '';
  const notes = await summarizeDirectStudyNotes(
    transcript,
    async (messages) => {
      seenSystem = messages[0].content;
      seenUser = messages[1].content;
      return brokenLatexReply;
    },
    cache,
  );

  // Verify strict separation between rules and transcript
  assert.match(seenSystem, /^<system_rules>/);
  assert.match(seenSystem, /<\/system_rules>$/);
  assert.match(seenUser, /<lecture_transcript>/);
  assert.match(seenUser, /<\/lecture_transcript>/);

  // Verify valid LaTeX is preserved AND malformed LaTeX is safely downgraded without throwing
  const md = buildMarkdown({
    filename: '工程數學.m4a',
    transcript,
    notes,
    model: 'Furen-std',
    generatedAt: '2026-11-24',
  });
  assertReadableNotes(md);
  await assertNotesMath(md);
  assert.match(md, /\\frac\{\\partial M\}\{\\partial y\}/);
  assert.match(md, /\\begin\{aligned\}/);
});

test('regression: simplified 5-step pipeline uses concise prompts, omits Stage 3/待確認, and keeps Economics GDP intact', async () => {
  // 1. Prompts stay concise, positive, contradiction-free, and free of single-lecture hardcoding or 待確認 markers
  for (const prompt of [
    DIRECT_HANDOUT_SYSTEM_PROMPT,
    LEARNING_NOTES_INSTRUCTION,
    TERMINOLOGY_SYSTEM_PROMPT,
  ]) {
    assert.doesNotMatch(
      prompt,
      /原音待確認|待確認|Languas|Fullier|服科會|General Deductive Process|非謬誤|非虛構/,
    );
  }
  assert.ok(
    DIRECT_HANDOUT_SYSTEM_PROMPT.length < 900,
    `DIRECT_HANDOUT_SYSTEM_PROMPT should stay concise (< 900 chars), got ${DIRECT_HANDOUT_SYSTEM_PROMPT.length}`,
  );
  // Prompts must not overfit to concrete test numbers like 10V / 5Ω / 2A
  assert.doesNotMatch(DIRECT_HANDOUT_SYSTEM_PROMPT, /10V|5Ω|2A/);
  assert.doesNotMatch(LEARNING_NOTES_INSTRUCTION, /10V|5Ω|2A/);

  // 2. Economics lecture discussing GDP must NEVER be corrupted or altered
  const econRaw =
    '大家好今天这堂总体经济学要介绍国内生产毛额 GDP 的支出法计算公式也就是 GDP = C + I + G + (X - M) 其中包含民间消费投资政府支出与净出口期末考占总成绩百分之四十';
  const initialPrompt = buildAsrInitialPrompt({
    domain: '总体经济学',
    terms: ['GDP', '國內生產毛額', '民間消費', '淨出口'],
    courseHint: '總體經濟學',
  });
  assert.match(initialPrompt, /總體經濟學/);
  assert.match(initialPrompt, /GDP/);
  assert.ok(initialPrompt.length <= 170);

  const corrCache = { signature: 'econ-gdp', parts: [] };
  let corrCalls = 0;
  const stage1Chat = async () => {
    corrCalls += 1;
    if (corrCalls === 1) return '';
    return '大家好，今天這堂總體經濟學要介紹國內生產毛額 GDP 的支出法計算公式，也就是 GDP = C + I + G + (X - M)，其中包含民間消費、投資、政府支出與淨出口；期末考占總成績百分之四十。';
  };
  const repairedEcon = await correctStudyTranscript(
    econRaw,
    stage1Chat,
    corrCache,
    undefined,
    '總體經濟學.m4a',
  );
  assert.match(repairedEcon, /國內生產毛額 GDP/);
  assert.doesNotMatch(repairedEcon, /ChatGPT|原音待確認|待確認/);

  const econCache = {
    signature: 'econ-gdp-sum',
    drafts: [],
    parts: [],
    merges: {},
  };
  const progressStages = [];
  let econSummaryCalls = 0;
  const econNotes = await summarizeDirectStudyNotes(
    repairedEcon,
    async () => {
      econSummaryCalls += 1;
      return [
        '## 這堂課在講什麼',
        '',
        '本堂總體經濟學課程介紹國內生產毛額 GDP 的支出法衡量方式與期末評分比重。**核心主線：透過支出法公式掌握總體產出的四大組成。**',
        '',
        '## 國內生產毛額 GDP 支出法',
        '',
        '國內生產毛額 Gross Domestic Product (GDP) 衡量一國在特定期間內生產的最終商品與勞務總市值。',
        '',
        '$$',
        '\\text{GDP} = C + I + G + (X - M)',
        '$$',
        '',
        '- **民間消費 $C$**：家庭對商品與勞務的消費支出。',
        '- **投資 $I$**：企業資本支出與存貨變動。',
        '- **政府支出 $G$**：政府購買商品與勞務之支出。',
        '- **淨出口 $X - M$**：出口減去進口。',
        '- **老師提醒**：期末考占總成績 40%。',
      ].join('\n');
    },
    econCache,
    {
      rawText: repairedEcon,
      filename: '總體經濟學.m4a',
      courseHint: '總體經濟學',
      onProgress: (stage) => progressStages.push(stage),
    },
  );

  // Exactly 1 Stage-2 LLM call (no Stage 3 extra audit call), never emits 'verifying'
  assert.equal(econSummaryCalls, 1);
  assert.deepEqual(progressStages, ['summarizing']);
  assert.match(econNotes, /Gross Domestic Product \(GDP\)/);
  assert.match(econNotes, /期末考[占佔]總成績 40%/);
  assert.doesNotMatch(econNotes, /ChatGPT|待確認|原音待確認|根據規則/);
  // Pure adaptive Markdown omits unrequested canned exam/summary sections (not force-injected)
  assert.doesNotMatch(econNotes, /^## 老師可能會考的考題$/m);
  assert.doesNotMatch(econNotes, /^## 總整理表$/m);

  // 3. Stray parenthetical 待確認 / meta rule leaks / 其他補充說明 are cleanly stripped without inserting 待確認
  const circuitTranscript =
    '這堂電路學例題使用 10V 直流電源串聯 5Ω 電阻，依歐姆定律電流為 I = 10V / 5Ω = 2A。';
  const circuitCache = {
    signature: 'circuit-clean',
    drafts: [],
    parts: [],
    merges: {},
  };
  const circuitNotes = await summarizeDirectStudyNotes(
    circuitTranscript,
    async () =>
      [
        '## 這堂課在講什麼',
        '',
        '本堂課示範歐姆定律基本電路計算。',
        '',
        '## 歐姆定律計算範例',
        '',
        '電源電壓為 10V、電阻為 5Ω，依歐姆定律得電流為 2A（原音待確認）。',
        '✅ 根據規則：不加入推測內容。',
        '',
        '## 其他補充說明',
        '',
        '此段應被自動移除。',
      ].join('\n'),
    circuitCache,
    { rawText: circuitTranscript },
  );
  assert.match(circuitNotes, /10V/);
  assert.match(circuitNotes, /5Ω/);
  assert.match(circuitNotes, /2A/);
  assert.doesNotMatch(circuitNotes, /原音待確認|待確認|根據規則|其他補充說明/);

  // 4. Structured JSON intro reply still omits canned intro tables/exams gracefully
  const introCache = {
    signature: 'intro-json',
    drafts: [],
    parts: [],
    merges: {},
  };
  const introNotes = await summarizeDirectStudyNotes(
    '今天是工程數學導論課，介紹學期大綱與評分標準，沒有計算題。',
    async () =>
      JSON.stringify({
        courseType: 'intro',
        overview: '本堂為工程數學導論課，介紹本學期大綱與評分方式。',
        chapters: [
          {
            title: '課程大綱與評分標準',
            body: '- 期中考 30%、期末考 40%、平時作業 30%。',
          },
          {
            title: '其他補充說明',
            body: '不應輸出。',
          },
        ],
        summaryTable: [{ topic: '罐頭表', content: '不應出現' }],
        pitfalls: [{ title: '不應出現', detail: '導論課無失分點' }],
        examQuestions: [
          { category: '計算題', question: '不應出現', answer: '不應出現' },
        ],
      }),
    introCache,
  );
  assert.match(introNotes, /課程大綱與評分標準/);
  assert.doesNotMatch(
    introNotes,
    /老師可能會考的考題|總整理表|常見失分點與迷思|其他補充說明/,
  );

  // 5. Fallback punctuation normalization keeps Simplified→Traditional + punctuation cleanly
  const normalizedFallback = normalizeTranscriptPunctuation(econRaw);
  assert.match(normalizedFallback, /總體經濟學/);
  assert.match(normalizedFallback, /GDP/);
  assert.match(normalizedFallback, /[，。]/);
});

test('NKUST iAI model filtering excludes non-chat models and sets Furen-std / Furen-omni defaults', () => {
  const officialIds = [
    'Asr',
    'Speaker',
    'Embedding',
    'Pic-large',
    'Furen-reranker',
    'Furen-coder',
    'Furen-std',
    'Furen-omni',
    'Pic-small',
    'Furen-max',
    'Furen-large',
    'Nkust',
    'Furen-agent',
  ];

  for (const blocked of [
    'Asr',
    'Speaker',
    'Embedding',
    'Furen-reranker',
    'Pic-large',
    'Pic-small',
  ]) {
    assert.equal(
      isNonChatModelId(blocked),
      true,
      `${blocked} must be excluded`,
    );
  }

  const selectable = filterSelectableLlmModels(officialIds);
  const aliases = selectable.map((m) => m.alias);
  assert.deepEqual(aliases, [
    'Furen-std',
    'Furen-large',
    'Furen-omni',
    'Furen-coder',
    'Furen-agent',
    'Furen-max',
    'Nkust',
  ]);
  assert.equal(DEFAULT_SUMMARY_MODEL, 'Furen-std');
  assert.equal(DEFAULT_FAST_MODEL, 'Furen-omni');
  assert.equal(
    resolveStage1Model('Furen-std', 'summary', selectable),
    'Furen-omni',
  );
  assert.equal(
    resolveStage1Model('Furen-large', 'summary', selectable),
    'Furen-omni',
  );
  assert.equal(
    resolveStage1Model('Furen-large', 'transcript', selectable),
    'Furen-large',
  );

  const byAlias = Object.fromEntries(LLM_MODELS.map((m) => [m.alias, m]));
  assert.equal(byAlias['Furen-std'].contextLength, 262_144);
  assert.equal(byAlias['Furen-omni'].contextLength, 262_144);
  assert.equal(byAlias['Furen-large'].contextLength, 1_048_576);
  assert.equal(byAlias['Furen-coder'].contextLength, 1_048_576);
  assert.equal(byAlias['Furen-agent'].contextLength, 1_048_576);
  assert.equal(
    byAlias['Furen-agent'].proposedBase,
    'nemotron-labs-cascade-3-30b',
  );
  assert.equal(byAlias['Furen-max'].proposedBase, 'inkling-2-small');
  assert.equal(byAlias['Furen-max'].contextLength, 131_072);
  assert.equal(byAlias['Nkust'].contextLength, 131_072);
});

test('export layer strips filler excuse lines and empty sections, and protects short-transcript specs', () => {
  const rawNotes = [
    '## 這堂課在講什麼',
    '',
    '本堂課介紹電路分析基本觀念。',
    '',
    '## 歐姆定律',
    '',
    '電壓與電流呈正比關係 $V = IR$。',
    '',
    '## 老師可能會考的考題',
    '',
    '本課為導論課，不適合提供考題。',
    '',
    '## 總整理表',
    '',
    '- 不適用。',
    '',
    '## 符號與單位',
    '',
    '無相關內容。',
    '',
    '## 補充範例',
    '',
    '### 小節一',
    '',
    '本段略。',
  ].join('\n');

  const cleaned = stripEmptyAndFillerSections(rawNotes);
  assert.match(cleaned, /## 這堂課在講什麼/);
  assert.match(cleaned, /## 歐姆定律/);
  assert.doesNotMatch(
    cleaned,
    /老師可能會考的考題|總整理表|符號與單位|補充範例|小節一|不適合|不適用|無相關內容|本段略/,
  );

  // Short transcript (< 200 chars) numeric+unit grounding strips unsourced specs cleanly without warnings
  const shortSource = '今天講歐姆定律，電源是 10V、電阻 5Ω，所以電流 2A。';
  const shortNote = [
    '## 歐姆定律',
    '- 電源為 10V、電阻 5Ω、電流 2A。',
    '- **工作頻率**：72MHz',
    '- 補充說明（64KB Flash）。',
  ].join('\n');
  const grounded = enforceSourceGrounding(shortNote, shortSource);
  assert.match(grounded, /10V/);
  assert.match(grounded, /5Ω/);
  assert.match(grounded, /2A/);
  assert.doesNotMatch(grounded, /72MHz|64KB|Datasheet|待確認/);
});

test('Web s2twp conversion converts Mainland electronics/tech idioms to Taiwan terminology identically to Rust', async () => {
  const input =
    '电子学课程复习二极管与晶体管原理，二極管和晶體管常搭配软件与硬件架构，保留 `二极管 = "diode"`。';
  const out = await toTraditionalStudyText(input);
  assert.match(out, /電子學課程複習二極體與電晶體原理/);
  assert.match(out, /二極體和電晶體常搭配軟體與硬體架構/);
  assert.match(out, /`二极管 = "diode"`/);
  assert.doesNotMatch(out, /二極管|晶體管|软件|硬件/);
});
