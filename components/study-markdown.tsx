import { useMemo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

type TocItem = {
  id: string;
  text: string;
};

function extractH2Headings(markdown: string): TocItem[] {
  const items: TocItem[] = [];
  let fence: string | null = null;
  for (const rawLine of markdown.split(/\r?\n/)) {
    const fenceMatch = rawLine.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1];
      else if (
        fenceMatch[1][0] === fence[0] &&
        fenceMatch[1].length >= fence.length
      ) {
        fence = null;
      }
      continue;
    }
    if (fence) continue;
    const h2 = rawLine.match(/^##\s+(.+?)\s*#*\s*$/);
    if (h2) {
      const text = h2[1].replace(/\*\*|`/g, '').trim();
      if (text) {
        items.push({ id: `note-sec-${items.length}`, text });
      }
    }
  }
  return items;
}

export function StudyMarkdown({ markdown }: { markdown: string }) {
  const headings = useMemo(() => extractH2Headings(markdown), [markdown]);
  let h2Counter = 0;

  return (
    <article className="markdown-preview">
      {headings.length >= 2 && (
        <nav className="md-toc" aria-label="講義目錄跳轉">
          <span className="md-toc-label">目錄跳轉</span>
          <div className="md-toc-links">
            {headings.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="md-toc-chip"
                onClick={(event) => {
                  event.preventDefault();
                  document
                    .getElementById(item.id)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                {item.text}
              </a>
            ))}
          </div>
        </nav>
      )}
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { trust: false, strict: 'warn' }]]}
        skipHtml
        components={{
          h2: ({ children }) => {
            const id = `note-sec-${h2Counter++}`;
            return (
              <h2 id={id} className="md-section-anchor">
                {children}
              </h2>
            );
          },
          table: ({ children }) => (
            <div className="md-table-scroll">
              <table>{children}</table>
            </div>
          ),
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          // Model output must not cause third-party asset requests.
          img: ({ alt }) => <span>{alt}</span>,
        }}
      >
        {markdown}
      </Markdown>
    </article>
  );
}
