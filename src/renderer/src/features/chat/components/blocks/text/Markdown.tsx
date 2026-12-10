import { useMemo, type ComponentProps, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/shared/lib/cn';
import { markdownComponents } from './markdown-components';
import { useMentions } from './mentions-context';

export interface MarkdownProps {
  children: string;
  /** Tighter rhythm for summaries inside rows and cards. */
  compact?: boolean;
  className?: string;
}

/** Agent-authored markdown with every element styled to the design system. */
export function Markdown({ children, compact, className }: MarkdownProps) {
  const mentions = useMentions();
  const components = useMemo<Components>(() => {
    if (!mentions) return markdownComponents;
    const anchor = markdownComponents.a as (props: ComponentProps<'a'>) => ReactNode;
    return {
      ...markdownComponents,
      a: (props) => mentions.render(props.href, props.children) ?? anchor(props),
    };
  }, [mentions]);
  const source = mentions ? mentions.link(children) : children;
  return (
    <div
      className={cn(
        'min-w-0 [overflow-wrap:anywhere] text-fg',
        compact ? 'text-sm' : 'text-base',
        '[&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
        className,
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
