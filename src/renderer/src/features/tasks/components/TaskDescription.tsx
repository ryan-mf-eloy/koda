import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useTranslation } from 'react-i18next';

export interface TaskDescriptionProps {
  markdown: string;
}

const components: Components = {
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
  strong: ({ children }) => <strong className="font-medium text-fg">{children}</strong>,
  code: ({ children }) => (
    <code className="rounded-xs bg-inset px-1 py-0.5 font-mono text-xs text-fg">{children}</code>
  ),
  a: ({ children, href }) => (
    <a href={href} className="text-info underline-offset-2 hover:underline">
      {children}
    </a>
  ),
};

/** The task description rendered as markdown, at reading size. */
export function TaskDescription({ markdown }: TaskDescriptionProps) {
  const { t } = useTranslation('tasks');
  if (!markdown.trim()) {
    return <p className="text-sm text-fg-faint">{t('drawer.noDescription')}</p>;
  }
  return (
    <div className="text-base leading-[22px] text-fg-secondary">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {markdown}
      </Markdown>
    </div>
  );
}
