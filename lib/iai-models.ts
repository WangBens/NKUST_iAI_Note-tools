export type ModelOption = {
  alias: string;
  proposedBase: string;
  contextLength: number;
  contextLabel: string;
  input: number;
  output: number;
  use: string;
  badge?: string;
};

export const DEFAULT_ASR_MODEL = 'Asr';
export const DEFAULT_FAST_MODEL = 'Furen-omni';
export const DEFAULT_SUMMARY_MODEL = 'Furen-std';

export const NON_CHAT_MODEL_IDS = new Set([
  'Asr',
  'Speaker',
  'Embedding',
  'Furen-reranker',
  'Pic-large',
  'Pic-small',
]);

export const LLM_MODELS: ModelOption[] = [
  {
    alias: 'Furen-std',
    proposedBase: 'nemotron-3-super-120b',
    contextLength: 262_144,
    contextLabel: '262K',
    input: 0.15,
    output: 0.3,
    use: '預設主力：穩定均衡的完整講義整理',
    badge: '預設主力',
  },
  {
    alias: 'Furen-large',
    proposedBase: 'nemotron-3-super-120b',
    contextLength: 1_048_576,
    contextLabel: '1M',
    input: 0.2,
    output: 0.4,
    use: '超長上下文，適合多小時長課堂與複雜脈絡',
    badge: '1M 長文',
  },
  {
    alias: 'Furen-omni',
    proposedBase: 'nemotron-omni-30b',
    contextLength: 262_144,
    contextLabel: '262K',
    input: 0.1,
    output: 0.2,
    use: '快速輕量：預設用於前導取樣與階段一逐字稿清理',
    badge: '快速整理',
  },
  {
    alias: 'Furen-coder',
    proposedBase: 'nemotron-3-super-120b',
    contextLength: 1_048_576,
    contextLabel: '1M',
    input: 0.2,
    output: 0.4,
    use: '程式設計與技術實作課程（1M 上下文）',
    badge: '1M 長文',
  },
  {
    alias: 'Furen-agent',
    proposedBase: 'nemotron-labs-cascade-3-30b',
    contextLength: 1_048_576,
    contextLabel: '1M',
    input: 0.15,
    output: 0.3,
    use: '代理型推理與長上下文課程整理（1M 上下文）',
    badge: '1M 長文',
  },
  {
    alias: 'Furen-max',
    proposedBase: 'inkling-2-small',
    contextLength: 131_072,
    contextLabel: '131K',
    input: 0.5,
    output: 1,
    use: '高階進階整理模型',
  },
  {
    alias: 'Nkust',
    proposedBase: 'Nkust',
    contextLength: 131_072,
    contextLabel: '131K',
    input: 0.09,
    output: 0.34,
    use: '高科校內專屬語言模型',
  },
];

export const ALLOWED_LLM_ALIASES = LLM_MODELS.map((m) => m.alias);

const NON_CHAT_PATTERN =
  /^(?:asr|whisper|speaker|s2-pro|embedding|bge-m3|.*reranker.*|pic-.*|flux.*|z-image)$/i;

/**
 * Returns true if the given model ID is a non-chat model (ASR, TTS, Embedding,
 * Reranker, or Image Generation) that must never appear in the note-generation LLM selector.
 */
export function isNonChatModelId(id: string): boolean {
  const trimmed = String(id ?? '').trim();
  if (!trimmed) return true;
  if (NON_CHAT_MODEL_IDS.has(trimmed)) return true;
  return NON_CHAT_PATTERN.test(trimmed);
}

/**
 * Filters a `/v1/models` ID list into selectable note-generation LLMs while
 * excluding ASR/TTS/Embedding/Reranker/Image models and preserving canonical metadata.
 */
export function filterSelectableLlmModels(
  remoteIds: readonly string[],
  fallback: readonly ModelOption[] = LLM_MODELS,
): ModelOption[] {
  const cleaned = remoteIds
    .map((id) => String(id ?? '').trim())
    .filter((id) => id && !isNonChatModelId(id));
  if (cleaned.length === 0) return [...fallback];

  const remoteSet = new Set(cleaned);
  const matched = fallback.filter((m) => remoteSet.has(m.alias));
  const knownAliases = new Set(fallback.map((m) => m.alias));
  const extras: ModelOption[] = [];
  for (const id of remoteSet) {
    if (knownAliases.has(id)) continue;
    extras.push({
      alias: id,
      proposedBase: id,
      contextLength: 131_072,
      contextLabel: '131K',
      input: 0,
      output: 0,
      use: '高科 iAI 可用語言模型',
    });
  }
  const combined = [...matched, ...extras];
  return combined.length > 0 ? combined : [...fallback];
}

/**
 * Resolves the model for Stage 1 transcript cleanup:
 * uses `Furen-omni` by default as the fast cleanup model in `summary` mode
 * (when available), falling back to the user-selected model otherwise.
 */
export function resolveStage1Model(
  selectedModel: string,
  mode: 'summary' | 'transcript',
  availableModels: readonly ModelOption[] = LLM_MODELS,
): string {
  if (
    mode === 'summary' &&
    availableModels.some((m) => m.alias === DEFAULT_FAST_MODEL)
  ) {
    return DEFAULT_FAST_MODEL;
  }
  return selectedModel || DEFAULT_SUMMARY_MODEL;
}
