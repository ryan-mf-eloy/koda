import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/shared/lib/cn';
import { markdownComponents } from './markdown-components';

export interface MarkdownProps {
  children: string;
  /** Tighter rhythm for summaries inside rows and cards. */
  compact?: boolean;
  className?: string;
}

/** Agent-authored markdown with every element styled to the design system. */
export function Markdown({ children, compact, className }: MarkdownProps) {
  return (
    <div
      className={cn(
        'min-w-0 [overflow-wrap:anywhere] text-fg',
        compact ? 'text-sm' : 'text-base',
        '[&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
        className,
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
