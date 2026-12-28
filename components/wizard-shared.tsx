'use client';

import { lazy, Suspense, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

const StudyMarkdown = lazy(() =>
  import('@/components/study-markdown').then((module) => ({
    default: module.StudyMarkdown,
  })),
);

import { LLM_MODELS as MODELS, type ModelOption } from '@/lib/iai-models';

export { MODELS, type ModelOption };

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
