import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/shared/lib/cn';

export interface MarkdownProps {
  children: string;
  className?: string;
}

/** Rendered markdown for instructions previews: quiet headings, tight lists. */
export function Markdown({ children, className }: MarkdownProps) {
  return (
    <div
      className={cn(
        'text-sm leading-relaxed text-fg-secondary',
        '[&_h1]:mt-4 [&_h1]:mb-1.5 [&_h1]:text-base [&_h1]:font-medium [&_h1]:text-fg [&_h1:first-child]:mt-0',
        '[&_h2]:mt-3 [&_h2]:mb-1 [&_h2]:text-sm [&_h2]:font-medium [&_h2]:text-fg',
        '[&_li]:my-0.5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5',
        '[&_code]:rounded-xs [&_code]:bg-inset [&_code]:px-1 [&_code]:font-mono [&_code]:text-xs',
        '[&_a]:text-info [&_a]:underline-offset-2 hover:[&_a]:underline [&_strong]:font-medium [&_strong]:text-fg',
        className,
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  );
}
