import { Converter } from 'opencc-js/cn2t';

let syncConverter: ((text: string) => string) | undefined;

export function toTraditionalStudyTextSync(value: string) {
  syncConverter ??= Converter({ from: 'cn', to: 'twp' });
  const convert = syncConverter;
  const convertProse = (line: string) => {
    let cursor = 0;
    let result = '';
    for (const span of line.matchAll(/(`+)(.*?)\1/g)) {
      result += convert(line.slice(cursor, span.index)) + span[0];
      cursor = span.index! + span[0].length;
    }
    return result + convert(line.slice(cursor));
  };
  let fence: string | null = null;
  return value
    .split('\n')
    .map((line) => {
      const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (marker) {
        if (!fence) fence = marker[1];
        else if (marker[1][0] === fence[0] && marker[1].length >= fence.length)
          fence = null;
        return line;
      }
      // English terminology, LaTeX commands, and complete programs stay intact.
      return fence ? line : convertProse(line);
    })
    .join('\n');
}

export async function toTraditionalStudyText(value: string) {
  return toTraditionalStudyTextSync(value);
}

/**
 * Unifies Simplified→Traditional Chinese (zh-TW) and restores readable Chinese
 * punctuation on long unpunctuated ASR paragraphs while preserving code blocks,
 * English terms, and numbers.
 */
export function normalizeTranscriptPunctuation(value: string): string {
  const trad = toTraditionalStudyTextSync(value);
  let fence: string | null = null;
  const lines = trad.split(/\r?\n/).map((line) => {
    const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) {
        fence = null;
      }
      return line;
    }
    if (fence) return line;
    let s = line
      // Normalize ASCII punctuation adjacent to CJK characters
      .replace(/([\u4e00-\u9fff])\s*,\s*/g, '$1，')
      .replace(/([\u4e00-\u9fff])\s*;\s*/g, '$1；')
      .replace(/([\u4e00-\u9fff])\s*\?\s*/g, '$1？')
      .replace(/([\u4e00-\u9fff])\s*!\s*/g, '$1！')
      .replace(/([\u4e00-\u9fff])\s*:\s*(?!\/)/g, '$1：');

    const cjkCount = (s.match(/[\u4e00-\u9fff]/g) ?? []).length;
    const hasSentencePunct = /[。！？.!?；;，,]/.test(s);
    if (cjkCount >= 24 && !hasSentencePunct) {
      // Convert inter-clause spaces between CJK tokens into Chinese commas
      s = s
        .replace(/([\u4e00-\u9fff])[ \t]+([\u4e00-\u9fff])/g, '$1，$2')
        .trim();
      // If still a long wall without breaks, insert light pause punctuation at natural
      // discourse boundaries first so compound technical terms aren't split mid-word.
      if (!/[，。！？]/.test(s) && cjkCount >= 36) {
        s = s.replace(
          /(?<=[\u4e00-\u9fff]{8})(?=另外|以及|但是|不過|因為|所以|例如|接著|然後|同時|包含|並且)/g,
          '，',
        );
      }
      if (!/[，。！？]/.test(s) && cjkCount >= 36) {
        s = s.replace(
          /([\u4e00-\u9fff]{28,36})(?=[\u4e00-\u9fff]{10})/g,
          '$1，',
        );
      }
      if (!/[。！？.!?]$/.test(s)) {
        s += '。';
      }
    }
    return s;
  });
  return lines.join('\n').trim();
}

/**
 * Builds a concise Traditional Chinese + punctuation-example ASR `initial_prompt`
 * strictly capped below 150 tokens (~180 characters / CJK+word tokens).
 */
export function buildAsrInitialPrompt(options: {
  domain?: string;
  terms?: string[];
  courseHint?: string;
}): string {
  const hint = toTraditionalStudyTextSync(options.courseHint ?? '').trim();
  const domainRaw = toTraditionalStudyTextSync(options.domain ?? '').trim();
  const domain = domainRaw || hint.split(/[，,、\s/／]+/)[0] || '大學課程';

  const hintTerms = hint
    ? hint
        .split(/[，,、\s/／;；]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    : [];
  const extracted = (options.terms ?? [])
    .map((t) => toTraditionalStudyTextSync(String(t ?? '')).trim())
    .filter((t) => t.length >= 2 && t.length <= 28);

  const seen = new Set<string>();
  const mergedTerms: string[] = [];
  for (const term of [...hintTerms, ...extracted]) {
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    mergedTerms.push(term);
    if (mergedTerms.length >= 20) break;
  }

  const prefix = `以下是${domain.includes('課程') ? domain : `大學${domain}課程`}錄音，請使用繁體中文與完整標點符號。`;
  if (!mergedTerms.length) return prefix.slice(0, 180);

  const prompt = `${prefix}常見術語：`;
  const chosen: string[] = [];
  for (const term of mergedTerms) {
    const candidate = `${prompt}${chosen.length ? '、' : ''}${term}。`;
    // Keep strictly <= 150 tokens (conservative cap: <= 170 chars)
    if (candidate.length > 170) break;
    chosen.push(term);
  }
  return chosen.length ? `${prompt}${chosen.join('、')}。` : prefix;
}
