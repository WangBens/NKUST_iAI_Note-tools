import test from 'node:test';
import { toTraditionalStudyText } from '../lib/study-text.ts';
import assert from 'node:assert/strict';
import {
  correctionMessages,
  correctStudyTranscript,
  createStage1ThrottleController,
  summarizeStudyTranscript,
  summarySignature,
  NOTES_REVIEW_SYSTEM_PROMPT,
  STUDY_PROMPT_VERSION,
  TERMINOLOGY_SYSTEM_PROMPT,
  compactTerminology,
  assertStudyNotesContent,
} from '../lib/study-notes.ts';
import {
  assertCompleteChatResponse,
  assertReadableNotes,
  buildMarkdown,
  executeChatWithRetry,
  extractChatContent,
  stripMarkdownFence,
  normalizeNotesMarkdown,
  extractErrorMessage,
  assertNotesMath,
} from '../lib/iai-workflow.ts';
import { encodeCheckpoint, decodeCheckpoint } from '../lib/study-checkpoint.ts';

function data(messages) {
  return JSON.parse(
    messages[1].content.slice(messages[1].content.indexOf('{')),
  );
}

test('correction has bounded adjacent context and outputs only the selected source', async () => {
  const chunks = ['前段'.repeat(250), 'y prime 等於 2x。', '後段'.repeat(250)];
  const input = data(correctionMessages(chunks, 1));
  assert.equal(input.source, chunks[1]);
  assert.equal(input.contextBefore.length, 400);
  assert.equal(input.contextAfter.length, 400);
  const cache = { signature: 'test', parts: [] };
  const result = await correctStudyTranscript(
    'y prime 等於 2x。',
    async (messages) =>
      messages[0].content === TERMINOLOGY_SYSTEM_PROMPT
        ? '微分：Derivative'
        : data(messages).source,
    cache,
  );
  assert.equal(result, 'y prime 等於 2x。');
  assert.equal(cache.terminology, '');
});

test('merge review keeps original evidence rather than promoting generated notes to source', async () => {
  const raw = '正合微分方程的原始條件。'.repeat(300);
  const cache = { signature: 'test', drafts: [], parts: [], merges: {} };
  let finalSource;
  const chat = async (messages) => {
    const payload = data(messages);
    if (
      messages[0].content.includes(NOTES_REVIEW_SYSTEM_PROMPT) &&
      payload.source.length > 2800
    )
      finalSource = payload.source;
    return '## 正合微分方程\n\n存在勢函數（Potential Function）。';
  };
  await summarizeStudyTranscript(raw, chat, cache, { rawText: raw });
  assert.match(finalSource, /原始條件/);
  assert.doesNotMatch(finalSource, /存在勢函數/);
});

test('escaped LaTeX commands are repaired only inside math, never in programs', () => {
  const input =
    '## 公式\n$\\\\frac{x}{y}$\n\n$$\n\\\\partial_x f=2x\\\\,y\n\\\\begin{aligned}a&=b \\\\ c&=d\\\\end{aligned}\n$$\n\n```python\npath = "C:\\\\Users"\n```';
  const normalized = normalizeNotesMarkdown(input);
  assert.match(normalized, /\$\\frac\{x\}\{y\}\$/);
  assert.match(normalized, /\\partial_x/);
  assert.match(normalized, /b \\\\ c/);
  assert.match(normalized, /C:\\\\Users/);
});

test('glossary accepts short word mappings but excludes guessed example equations', () => {
  const glossary = compactTerminology(
    '- 政核 → 正合方程（Exact Differential Equation）\n- 解碼 → M = 3x²y\n- 噪音 → 無法辨識，不列入',
  );
  assert.match(glossary, /Exact Differential Equation/);
  assert.doesNotMatch(glossary, /3x|噪音/);
});

test('literal layout escapes normalize without changing math commands or program strings', () => {
  const source =
    '## 公式\\n\\n$$\\n\\nu=1\\n$$\n\n```python\nprint("\\n")\n```';
  const normalized = normalizeNotesMarkdown(source);
  assert.match(normalized, /## 公式\n\n\$\$\n\\nu=1\n\$\$/);
  assert.match(normalized, /print\("\\n"\)/);
  const scope = normalizeNotesMarkdown(
    '## 已學概念\n可靠內容。\n- 本段未涉及其他方法。\n\n```python\nprint("本段未涉及其他方法")\n```',
  );
  assert.doesNotMatch(scope, /- 本段未涉及/);
  assert.match(scope, /print\("本段未涉及其他方法"\)/);
});

test('provider error messages cannot echo API credentials into the UI', () => {
  const message = extractErrorMessage(
    '{"error":{"message":"invalid key sk-test-placeholder-123456 and Bearer another-private-token"}}',
    'failed',
  );
  assert.doesNotMatch(message, /sk-test|another-private-token/);
  assert.match(message, /已隱藏/);
});

test('unrenderable math is rejected while program dollar signs stay literal', async () => {
  await assertNotesMath(
    '## 公式\n$$\n\\frac{1}{2}\n$$\n\n```bash\necho "$PATH"\n```',
  );
  await assert.rejects(
    assertNotesMath('公式：$\\unknownCourseMacro{x}$'),
    /LaTeX/,
  );
  await assert.rejects(assertNotesMath('公式：$frac{x}{y}$'), /LaTeX/);
  await assert.rejects(assertNotesMath('公式：$\\\\\\ partial x$'), /LaTeX/);
  await assert.rejects(assertNotesMath('公式：$\n\\\\Phi(x,y)=C$'), /LaTeX/);
  await assertNotesMath('`$\\unknownMacro$` 是程式字串，不是數學公式。');
});

test('formula repair receives the exact rejected expression and parser diagnostic', async () => {
  let reviews = 0;
  const result = await summarizeStudyTranscript(
    '積分二x。',
    async (messages) => {
      if (!messages[0].content.includes(NOTES_REVIEW_SYSTEM_PROMPT))
        return '## 積分\n$\\unknownCourseMacro{x}$';
      reviews += 1;
      if (reviews === 1) return '## 積分\n$\\unknownCourseMacro{x}$';
      const feedback = JSON.parse(
        messages[2].content.slice(messages[2].content.indexOf('{')),
      );
      assert.equal(feedback.invalidFormula, '\\unknownCourseMacro{x}');
      assert.match(feedback.syntaxError, /unknownCourseMacro/);
      return '## 積分\n$\\int 2x\\,dx=x^2+C$';
    },
    { signature: 'test', drafts: [], parts: [], merges: {} },
  );
  assert.equal(reviews, 2);
  assert.match(result, /x\^2/);
});

test('failed merge review reuses its complete draft on resume', async () => {
  const text = '微分概念說明。'.repeat(600);
  const cache = { signature: 'test', drafts: [], parts: [], merges: {} };
  let mergeCalls = 0;
  let failMergeReview = true;
  const chat = async (messages) => {
    const payload = data(messages);
    if (payload.parts) mergeCalls += 1;
    if (
      messages[0].content.includes(NOTES_REVIEW_SYSTEM_PROMPT) &&
      payload.source.length > 2800 &&
      failMergeReview
    )
      throw new Error('temporary provider failure');
    return '## 微分\n導數表示瞬時變化率。';
  };
  await assert.rejects(summarizeStudyTranscript(text, chat, cache));
  assert.equal(mergeCalls, 1);
  assert.equal(Object.keys(cache.mergeDrafts).length, 1);
  failMergeReview = false;
  await summarizeStudyTranscript(text, chat, cache);
  assert.equal(mergeCalls, 1);
});

test('long lecture reader review stays source-bounded and never copies a poisoned draft', async () => {
  const raw = Array.from(
    { length: 800 },
    (_, index) => `第${index}段二極體正半週整流與電容濾波。`,
  ).join('\n');
  const cache = { signature: 'test', drafts: [], parts: [], merges: {} };
  let readerCalls = 0;
  await summarizeStudyTranscript(
    raw,
    async (messages) => {
      const payload = data(messages);
      assert.ok(!payload.parts, 'must not request a whole-lecture merge');
      if (messages[0].content.startsWith('這是最終讀者版')) {
        readerCalls += 1;
        assert.ok(payload.source.length <= 2800);
        assert.equal(payload.draft, '');
        assert.equal(payload.corrected, undefined);
      }
      return '## 整流與濾波\n\n二極體整流，電容平滑輸出。';
    },
    cache,
    { rawText: raw },
  );
  assert.ok(readerCalls > 1);
  assert.equal(Object.keys(cache.readerParts).length, readerCalls);
});

test('truncated correction splits into smaller pieces and preserves text', async () => {
  const text = Array.from(
    { length: 120 },
    (_, index) => `第${index}題的微分課程說明。`,
  ).join('');
  const cache = { signature: 'test', parts: [], terminology: '' };
  let truncated = 0;
  const result = await correctStudyTranscript(
    text,
    async (messages) => {
      const source = data(messages).source;
      if (source.length > 1000) {
        truncated += 1;
        throw new Error('LLM 輸出達到長度上限，內容未完整產生');
      }
      return source;
    },
    cache,
  );
  assert.ok(truncated > 0);
  assert.equal(result.replace(/\s/g, ''), text.replace(/\s/g, ''));
  assert.equal(cache.parts.length, 1);
  assert.ok(Object.keys(cache.subparts).length > 1);
});

test('unconfirmed details trigger a bounded repair rather than a successful export', async () => {
  const cache = { signature: 'test', drafts: [], parts: [], merges: {} };
  let reviews = 0;
  const result = await summarizeStudyTranscript(
    '微分定義。',
    async (messages) => {
      if (!messages[0].content.includes(NOTES_REVIEW_SYSTEM_PROMPT))
        return '## 微分\n待確認';
      reviews += 1;
      return reviews === 1
        ? '## 微分\n待確認'
        : '## 微分\n導數表示瞬時變化率。';
    },
    cache,
    { filename: '工程數學.m4a' },
  );
  assert.equal(reviews, 2);
  assert.doesNotMatch(result, /待確認/);
  await assert.rejects(
    summarizeStudyTranscript(
      '雜音',
      async () => '本段錄音沒有足夠的可辨識學習內容。',
      { signature: 'test', drafts: [], parts: [], merges: {} },
    ),
    /未產生可靠學習重點/,
  );
});

test('Traditional Chinese conversion keeps English, LaTeX and source programs unchanged', async () => {
  assert.equal(
    await toTraditionalStudyText('请执行 `变量 = "输入"`。'),
    '請執行 `变量 = "输入"`。',
  );
  const result = await toTraditionalStudyText(
    '输入电压与输出电流，Bridge Rectifier。\n$\\frac{x}{y}$\n\n```python\n变量 = "输入电压"\n```',
  );
  assert.match(result, /輸入電壓與輸出電流/);
  assert.match(result, /Bridge Rectifier/);
  assert.match(result, /\\frac\{x\}\{y\}/);
  assert.match(result, /变量 = "输入电压"/);
});

test('source review replaces an incorrect draft and retry reuses the completed draft', async () => {
  const cache = { signature: 'test', drafts: [], parts: [], merges: {} };
  let calls = 0;
  let reviewFails = true;
  const chat = async (messages) => {
    calls += 1;
    if (!messages[0].content.includes(NOTES_REVIEW_SYSTEM_PROMPT))
      return '## 積分\n\n$$\n\\int 2x\\,dx=x^3+C\n$$';
    assert.equal(data(messages).source, '積分二x dx等於x平方加C。');
    if (reviewFails) throw new Error('provider temporarily unavailable');
    return '## 積分\n\n$$\n\\int 2x\\,dx=x^2+C\n$$';
  };
  const options = {
    rawText: '積分二x dx等於x平方加C。',
    correctedParts: ['積分 2x dx 等於 x²+C。'],
  };
  await assert.rejects(
    summarizeStudyTranscript('積分 2x dx 等於 x²+C。', chat, cache, options),
  );
  assert.equal(cache.drafts.length, 1);
  assert.equal(cache.parts.length, 0);
  reviewFails = false;
  const result = await summarizeStudyTranscript(
    '積分 2x dx 等於 x²+C。',
    chat,
    cache,
    options,
  );
  assert.match(result, /x\^2/);
  assert.doesNotMatch(result, /x\^3/);
  assert.equal(calls, 3);
  assert.equal(cache.parts.length, 1);
});

test('cache signature changes for middle-of-source edits and prompt version', () => {
  const a = summarySignature('corrected', 'head OLD tail', 'Furen-std', '');
  const b = summarySignature('corrected', 'head NEW tail', 'Furen-std', '');
  assert.notEqual(a, b);
  assert.match(a, new RegExp(STUDY_PROMPT_VERSION));
});

test('global exactness criterion cannot omit its differentiability and domain assumptions', () => {
  assert.throws(
    () => assertStudyNotesContent('中心抽頭整流每顆 PIV = $V_m + V_D$。'),
    /不能寫成/,
  );
  assert.throws(() => assertStudyNotesContent('磁鏈守恆 N1Φ=N2Φ。'), /不能用/);
  assert.throws(
    () => assertStudyNotesContent('潛函數的定義。'),
    /Potential Function/,
  );
  assert.doesNotThrow(() =>
    assertStudyNotesContent('勢函數（Potential Function）的偏導對應係數。'),
  );
  assert.throws(
    () => assertStudyNotesContent('完全微分方程：偏導相等即可判別。'),
    /必要前提/,
  );
  assert.doesNotThrow(() =>
    assertStudyNotesContent(
      '完全微分方程：M、N 在開單連通區域上具有連續的一階偏導數，偏導相等即可判別。',
    ),
  );
  assert.doesNotThrow(() => assertStudyNotesContent('二極體整流與濾波。'));
});

test('reasoning-only and unfinished thinking output never become learning notes', () => {
  assert.equal(
    extractChatContent({
      choices: [
        { message: { content: '', reasoning_content: 'private analysis' } },
      ],
    }),
    '',
  );
  assert.equal(
    extractChatContent({
      choices: [{ message: { content: '<think>unfinished analysis' } }],
    }),
    '',
  );
  assert.equal(
    extractChatContent({
      choices: [
        { message: { content: '<think>analysis</think>## 正文\n內容' } },
      ],
    }),
    '## 正文\n內容',
  );
});

test('truncated and filtered model responses cannot be exported as complete notes', () => {
  assert.throws(
    () =>
      assertCompleteChatResponse({ choices: [{ finish_reason: 'length' }] }),
    /長度上限/,
  );
  assert.throws(
    () =>
      assertCompleteChatResponse({
        choices: [{ finish_reason: 'content_filter' }],
      }),
    /未提供完整內容/,
  );
  assert.doesNotThrow(() =>
    assertCompleteChatResponse({ choices: [{ finish_reason: 'stop' }] }),
  );
});

test('Markdown keeps fenced programs intact and rejects unclosed math or code', () => {
  const code = '```python\n# a Python comment\nprint(2)\n```';
  assert.equal(stripMarkdownFence(code), code);
  assert.equal(
    stripMarkdownFence('```markdown\n## 概念\n內容\n```'),
    '## 概念\n內容',
  );
  const result = buildMarkdown({
    filename: 'lecture.m4a',
    transcript: '內容',
    notes: '# 主題\n\n' + code,
    generatedAt: '2026/10/7',
  });
  assert.match(result, /## 主題/);
  assert.match(result, /```python\n# a Python comment\nprint\(2\)\n```/);
  assert.throws(() => assertReadableNotes('## 公式\n$$\nx^2'), /未完整閉合/);
  assert.throws(() => assertReadableNotes('```python\nprint(2)'), /未完整閉合/);
  assert.doesNotThrow(() => assertReadableNotes('## 公式\n$$\nx^2\n$$'));
});

test('executeChatWithRetry retries HTTP 504, transient network timeouts, and 429 while aborting immediately on 401 and budget_exceeded', async () => {
  // 1. HTTP 504 retries and succeeds
  let attempts504 = 0;
  const ok504 = await executeChatWithRetry({
    taskLabel: '逐字稿校正',
    maxAttempts: 3,
    waitDelay: async () => {},
    send: async () => {
      attempts504 += 1;
      if (attempts504 < 3) {
        return {
          status: 504,
          raw: JSON.stringify({ error: { message: 'Gateway Time-out' } }),
          retryAfter: null,
        };
      }
      return {
        status: 200,
        raw: JSON.stringify({
          choices: [
            { message: { content: '校正成功' }, finish_reason: 'stop' },
          ],
        }),
        retryAfter: null,
      };
    },
  });
  assert.equal(ok504, '校正成功');
  assert.equal(attempts504, 3);

  // 2. Transient network/timeout error retries and succeeds
  let attemptsNet = 0;
  const okNet = await executeChatWithRetry({
    taskLabel: '逐字稿校正',
    maxAttempts: 3,
    waitDelay: async () => {},
    send: async () => {
      attemptsNet += 1;
      if (attemptsNet === 1) {
        throw new TypeError('fetch failed: ETIMEDOUT');
      }
      return {
        status: 200,
        raw: JSON.stringify({
          choices: [
            { message: { content: '重連成功' }, finish_reason: 'stop' },
          ],
        }),
        retryAfter: null,
      };
    },
  });
  assert.equal(okNet, '重連成功');
  assert.equal(attemptsNet, 2);

  // 3. HTTP 429 triggers onRateLimit and retries
  let rateLimitSignals = 0;
  let attempts429 = 0;
  const ok429 = await executeChatWithRetry({
    taskLabel: '逐字稿校正',
    maxAttempts: 3,
    onRateLimit: () => {
      rateLimitSignals += 1;
    },
    waitDelay: async () => {},
    send: async () => {
      attempts429 += 1;
      if (attempts429 === 1) {
        return {
          status: 429,
          raw: JSON.stringify({ error: { message: 'Too Many Requests' } }),
          retryAfter: '1',
        };
      }
      return {
        status: 200,
        raw: JSON.stringify({
          choices: [
            { message: { content: '限流後成功' }, finish_reason: 'stop' },
          ],
        }),
        retryAfter: null,
      };
    },
  });
  assert.equal(ok429, '限流後成功');
  assert.equal(rateLimitSignals, 1);

  // 4. HTTP 401 never retries
  let attempts401 = 0;
  await assert.rejects(
    executeChatWithRetry({
      taskLabel: '逐字稿校正',
      maxAttempts: 3,
      waitDelay: async () => {},
      send: async () => {
        attempts401 += 1;
        return {
          status: 401,
          raw: JSON.stringify({ error: { message: 'Invalid API key' } }),
          retryAfter: null,
        };
      },
    }),
    /HTTP 401/,
  );
  assert.equal(attempts401, 1);

  // 5. budget_exceeded never retries (even if upstream sends 429)
  let attemptsBudget = 0;
  let budgetRateLimitSignals = 0;
  await assert.rejects(
    executeChatWithRetry({
      taskLabel: '逐字稿校正',
      maxAttempts: 3,
      onRateLimit: () => {
        budgetRateLimitSignals += 1;
      },
      waitDelay: async () => {},
      send: async () => {
        attemptsBudget += 1;
        return {
          status: 429,
          raw: JSON.stringify({
            error: { message: 'budget_exceeded: user over budget' },
          }),
          retryAfter: null,
        };
      },
    }),
    /budget_exceeded/,
  );
  assert.equal(attemptsBudget, 1);
  assert.equal(budgetRateLimitSignals, 0);
});

function makeUniqueChunk(chunkNo, targetChars = 2900, bodyPrefix = '') {
  const sentences = [];
  let len = 0;
  let seq = 1;
  if (bodyPrefix) {
    sentences.push(bodyPrefix);
    len += bodyPrefix.length;
  }
  while (len < targetChars) {
    const line = `第${chunkNo}段第${seq}條說明向量微積分與常微分方程概念編號${chunkNo * 1000 + seq}。`;
    sentences.push(line);
    len += line.length;
    seq += 1;
  }
  return sentences.join('');
}

test('Stage 1 dynamically throttles global concurrency from 3 to 1 upon HTTP 429', async () => {
  const chunks = Array.from({ length: 6 }, (_, i) => makeUniqueChunk(i + 1));
  const raw = chunks.join('\n\n');
  const cache = { signature: 'throttle-429', parts: [], terminology: '' };
  const controller = createStage1ThrottleController(3);
  const warnings = [];

  let inFlight = 0;
  let peakBefore429 = 0;
  let peakAfterDrain = 0;
  let triggered429 = false;
  let drainedAfter429 = false;

  const result = await correctStudyTranscript(
    raw,
    async (messages) => {
      const payload = data(messages);
      inFlight += 1;
      if (!triggered429) {
        peakBefore429 = Math.max(peakBefore429, inFlight);
      } else if (drainedAfter429) {
        peakAfterDrain = Math.max(peakAfterDrain, inFlight);
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
      try {
        if (!triggered429 && payload.segment === 2) {
          triggered429 = true;
          throw Object.assign(
            new Error('逐字稿校正失敗：HTTP 429 Too Many Requests'),
            {
              status: 429,
            },
          );
        }
        return payload.source;
      } finally {
        inFlight -= 1;
        if (triggered429 && inFlight === 0) {
          drainedAfter429 = true;
        }
      }
    },
    cache,
    undefined,
    'eng-math.m4a',
    undefined,
    {
      throttleController: controller,
      rateLimitBackoffMs: 5,
      onWarning: (w) => warnings.push(w),
    },
  );

  assert.equal(controller.getLimit(), 1);
  assert.equal(controller.isThrottled(), true);
  assert.ok(
    peakBefore429 >= 2,
    `expected parallel start, got ${peakBefore429}`,
  );
  assert.equal(peakAfterDrain, 1, 'must stay strictly serial after 429 drain');
  assert.ok(cache.parts.length >= 6);
  assert.ok(warnings.some((w) => /429/.test(w) && /降速為 1/.test(w)));
  assert.match(result, /第6段第1條說明/);
});

test('Stage 1 falls back to Traditional + punctuated original chunk on 504 or timeout without aborting batch', async () => {
  const seg1 = makeUniqueChunk(1, 2700);
  const seg2 = Array.from(
    { length: 42 },
    (_, i) =>
      `第${i + 1}节大家今天要复习复数运算和傅立叶级数并且讨论头发干燥与手表公里数另外注意误差分析`,
  ).join(' ');
  const seg3 = makeUniqueChunk(3, 2700);
  const raw = [seg1, seg2, seg3].join('\n\n');

  for (const failure of [
    Object.assign(new Error('逐字稿校正失敗：IAI 回傳 HTTP 504'), {
      status: 504,
      transient: true,
    }),
    Object.assign(new Error('逐字稿校正過程連線中斷或逾時（ETIMEDOUT）'), {
      transient: true,
      code: 'network_timeout',
    }),
  ]) {
    const cache = { signature: 'fallback-test', parts: [], terminology: '' };
    const warnings = [];
    const output = await correctStudyTranscript(
      raw,
      async (messages) => {
        const payload = data(messages);
        if (payload.segment === 2) {
          throw failure;
        }
        return `【已校正第${payload.segment}段】${payload.source}`;
      },
      cache,
      undefined,
      'math.m4a',
      undefined,
      {
        rateLimitBackoffMs: 0,
        onWarning: (w) => warnings.push(w),
      },
    );

    assert.ok(cache.parts.length >= 3);
    assert.match(cache.parts[0], /【已校正第1段】/);
    assert.match(cache.parts[cache.parts.length - 1], /【已校正第/);
    // Fallback chunk must be converted to Traditional Chinese with punctuation restored
    assert.match(cache.parts[1], /複習複數運算/);
    assert.match(cache.parts[1], /頭髮乾燥/);
    assert.match(cache.parts[1], /[，。]/);
    assert.doesNotMatch(cache.parts[1], /复习|复数|头发/);
    assert.ok(warnings.some((w) => /第 2 段/.test(w) && /回退/.test(w)));
    assert.ok(cache.warnings?.some((w) => /第 2 段/.test(w)));
    assert.match(output, /【已校正第1段】/);

    // Verify checkpoint round-trip accepts cache.warnings
    const encoded = encodeCheckpoint({
      version: 1,
      savedAt: Date.now(),
      filename: 'math.m4a',
      model: 'Furen-std',
      mode: 'transcript',
      preference: '',
      raw,
      transcript: output,
      correction: cache,
      summary: null,
    });
    const decoded = decodeCheckpoint(encoded);
    assert.deepEqual(decoded.correction?.warnings, cache.warnings);
  }
});

test('Stage 1 aborts immediately on HTTP 401 and budget_exceeded without falling back', async () => {
  const raw = [
    makeUniqueChunk(1, 2700),
    makeUniqueChunk(2, 2700),
    makeUniqueChunk(3, 2700),
  ].join('\n\n');

  for (const [label, fatalError] of [
    [
      'HTTP 401',
      Object.assign(new Error('逐字稿校正失敗（HTTP 401）：Unauthorized'), {
        status: 401,
        code: 'auth_error',
      }),
    ],
    [
      'budget_exceeded',
      Object.assign(new Error('iAI API 額度已用完（budget_exceeded）'), {
        status: 429,
        code: 'budget_exceeded',
      }),
    ],
  ]) {
    const cache = { signature: `fatal-${label}`, parts: [], terminology: '' };
    await assert.rejects(
      correctStudyTranscript(
        raw,
        async (messages) => {
          const payload = data(messages);
          if (payload.segment === 2) throw fatalError;
          return payload.source;
        },
        cache,
      ),
      new RegExp(label === 'HTTP 401' ? '401' : 'budget_exceeded'),
    );
    assert.equal(cache.parts.length, 0);
    assert.equal(cache.warnings, undefined);
  }
});
