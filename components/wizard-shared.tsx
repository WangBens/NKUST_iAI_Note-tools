'use client';

import { lazy, Suspense, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

const StudyMarkdown = lazy(() =>
  import('@/components/study-markdown').then((module) => ({
    default: module.StudyMarkdown,
  })),
);

export type ModelOption = {
  alias: string;
  proposedBase: string;
  input: number;
  output: number;
  use: string;
};

export const MODELS: ModelOption[] = [
  {
    alias: 'Nkust',
    proposedBase: 'Nkust',
    input: 0.09,
    output: 0.34,
    use: '高科校內專屬語言模型',
  },
  {
    alias: 'Furen-omni',
    proposedBase: 'nemotron-omni-30b',
    input: 0.1,
    output: 0.2,
    use: '多模態與一般整理',
  },
  {
    alias: 'Furen-std',
    proposedBase: 'nemotron-3-super-120b',
    input: 0.15,
    output: 0.3,
    use: '穩定、均衡的文字整理',
  },
  {
    alias: 'Furen-coder',
    proposedBase: 'nemotron-3-super-120b',
    input: 0.2,
    output: 0.4,
    use: '程式設計與技術課程',
  },
  {
    alias: 'Furen-large',
    proposedBase: 'nemotron-3-super-120b',
    input: 0.2,
    output: 0.4,
    use: '長篇內容與複雜脈絡',
  },
  {
    alias: 'Furen-max',
    proposedBase: 'nvidia-nemotron-3-ultra-550b-a55b',
    input: 0.5,
    output: 1,
    use: '最高階整理與推理',
  },
];

export const STEP_LABELS = ['驗證', '錄音', '輸出', '要求', '處理', '結果'];

export function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError';
}

export async function waitWithCountdown(
  milliseconds: number,
  signal: AbortSignal,
  onTick: (seconds: number) => void,
) {
  const end = Date.now() + milliseconds;
  while (Date.now() < end) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    onTick(Math.max(1, Math.ceil((end - Date.now()) / 1000)));
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(
        resolve,
        Math.min(1000, end - Date.now()),
      );
      signal.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timeout);
          reject(new DOMException('Aborted', 'AbortError'));
        },
        { once: true },
      );
    });
  }
}

export function StepBack({
  onClick,
  children = '上一步',
}: {
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button type="button" className="back-link" onClick={onClick}>
      <ArrowLeft size={16} />
      {children}
    </button>
  );
}

export function MarkdownPreview({ markdown }: { markdown: string }) {
  return (
    <Suspense fallback={<p>正在載入筆記排版…</p>}>
      <StudyMarkdown markdown={markdown} />
    </Suspense>
  );
}
