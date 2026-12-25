import {
  Children,
  isValidElement,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import rehypeKatex from 'rehype-katex';
import { unified } from 'unified';
import 'katex/dist/katex.min.css';

type TocItem = {
  id: string;
  key: string;
  text: string;
};

type MdastNode = {
  type?: string;
  depth?: number;
  value?: string;
  alt?: string;
  children?: MdastNode[];
};

const SAFE_HREF_RE = /^(?:https?:\/\/|mailto:|#)/i;

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  return SAFE_HREF_RE.test(href.trim());
}

function normalizeHeadingKey(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function toHeadingSlug(text: string, fallbackIndex: number): string {
  const base = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return base || `sec-${fallbackIndex}`;
}

function extractMdastText(node: MdastNode): string {
  if (!node) return '';
  if (typeof node.value === 'string') return node.value;
  if (node.type === 'image' && typeof node.alt === 'string') return node.alt;
  if (Array.isArray(node.children)) {
    return node.children.map(extractMdastText).join('');
  }
  return '';
}

function extractReactText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractReactText).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractReactText(node.props.children);
  }
  return Children.toArray(node).map(extractReactText).join('');
}

function extractH2Headings(markdown: string): TocItem[] {
  const items: TocItem[] = [];
  const usedIds = new Map<string, number>();

  try {
    const tree = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkMath)
      .parse(markdown) as MdastNode;

    const visit = (node: MdastNode) => {
      if (node.type === 'heading' && node.depth === 2) {
        const text = extractMdastText(node).replace(/\s+/g, ' ').trim();
        if (text) {
          const slug = toHeadingSlug(text, items.length);
          const count = (usedIds.get(slug) ?? 0) + 1;
          usedIds.set(slug, count);
          const id = count === 1 ? `note-${slug}` : `note-${slug}-${count}`;
          items.push({ id, key: normalizeHeadingKey(text), text });
        }
        return;
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) visit(child);
      }
    };
    visit(tree);
  } catch {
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
        const text = h2[1].replace(/\*\*|`|__/g, '').trim();
        if (text) {
          const slug = toHeadingSlug(text, items.length);
          const count = (usedIds.get(slug) ?? 0) + 1;
          usedIds.set(slug, count);
          const id = count === 1 ? `note-${slug}` : `note-${slug}-${count}`;
          items.push({ id, key: normalizeHeadingKey(text), text });
        }
      }
    }
  }

  return items;
}

export function StudyMarkdown({ markdown }: { markdown: string }) {
  const headings = useMemo(() => extractH2Headings(markdown), [markdown]);
  const [activeId, setActiveId] = useState<string>('');
  const bodyRef = useRef<HTMLDivElement | null>(null);

  // Per-render ID queues keyed by normalized heading text so formatted headings
  // always map deterministically to their TOC entry.
  const idQueues = new Map<string, string[]>();
  for (const item of headings) {
    const list = idQueues.get(item.key);
    if (list) list.push(item.id);
    else idQueues.set(item.key, [item.id]);
  }
  let fallbackIndex = 0;

  const scrollToHeading = (id: string) => {
    setActiveId(id);
    const target = document.getElementById(id);
    const container = bodyRef.current;
    if (!target) return;
    if (container && container.contains(target)) {
      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const offsetTop =
        targetRect.top - containerRect.top + container.scrollTop - 16;
      container.scrollTo({
        top: Math.max(0, offsetTop),
        behavior: 'smooth',
      });
    } else {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div
      className={`md-reader-layout${headings.length >= 2 ? ' has-toc' : ''}`}
    >
      {headings.length >= 2 && (
        <aside className="md-toc-sidebar" aria-label="講義目錄跳轉">
          <div className="md-toc-head">
            <span className="md-toc-label">目錄跳轉（{headings.length}）</span>
          </div>
          <nav className="md-toc-list">
            {headings.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className={`md-toc-link${activeId === item.id ? ' is-active' : ''}`}
                onClick={(event) => {
                  event.preventDefault();
                  scrollToHeading(item.id);
                }}
              >
                {item.text}
              </a>
            ))}
          </nav>
        </aside>
      )}
      <article ref={bodyRef} className="markdown-preview md-reader-body">
        <Markdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[[rehypeKatex, { trust: false, strict: 'warn' }]]}
          skipHtml
          components={{
            h2: ({ children }) => {
              const plain = extractReactText(children);
              const key = normalizeHeadingKey(plain);
              const queue = idQueues.get(key);
              const id =
                queue && queue.length > 0
                  ? queue.shift()!
                  : `note-${toHeadingSlug(plain, fallbackIndex++)}`;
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
            a: ({ children, href }) =>
              isSafeHref(href) ? (
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {children}
                </a>
              ) : (
                <span>{children}</span>
              ),
            // Model output must not cause third-party asset requests or raw HTML injection.
            img: ({ alt }) => <span>{alt}</span>,
          }}
        >
          {markdown}
        </Markdown>
      </article>
    </div>
  );
}
