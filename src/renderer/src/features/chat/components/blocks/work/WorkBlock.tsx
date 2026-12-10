import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Collapse, Shimmer } from '@/design-system/motion';
import { formatDuration } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';
import { ToolCallRow } from './ToolCallRow';
import { useElapsed } from './use-elapsed';

export interface WorkBlockProps {
  block: BlockOf<'work'>;
}

/** Reasoning and tool calls folded into one line: "Worked for 38s ›". */
export function WorkBlock({ block }: WorkBlockProps) {
  const { t } = useBlocksT();
  const running = block.status === 'running';
  const [open, setOpen] = useState(false);
  const seconds = useElapsed(block.durationSeconds, running);
  const current = running
    ? ([...block.calls].reverse().find((call) => call.status === 'running') ?? block.calls.at(-1))
    : undefined;
  const failed = block.calls.filter((call) => call.status === 'failed').length;
  const duration = formatDuration(seconds);

  return (
    <div className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="group flex h-7 w-fit max-w-full items-center gap-1.5 rounded-md pr-1.5 pl-0.5 text-sm text-fg-muted transition-colors duration-(--duration-fast) hover:text-fg"
      >
        {running ? (
          <Shimmer className="font-medium">{t('work.working', { duration })}</Shimmer>
        ) : (
          <span>{t('work.worked', { duration })}</span>
        )}
        <span className="text-fg-faint tabular">
          · {t('work.steps', { count: block.calls.length })}
        </span>
        {failed > 0 ? (
          <span className="text-danger/90">· {t('work.failed', { count: failed })}</span>
        ) : null}
        <ChevronRight
          strokeWidth={1.75}
          aria-hidden
          className={cn(
            'size-3.5 text-fg-faint transition-transform duration-(--duration-base) group-hover:text-fg-muted',
            open && 'rotate-90',
          )}
        />
      </button>
      {running && current && !open ? (
        <p className="flex min-w-0 items-center gap-1.5 pl-0.5 text-xs text-fg-muted">
          <span className="shrink-0">{current.label}</span>
          {current.target ? <span className="truncate font-mono">{current.target}</span> : null}
        </p>
      ) : null}
      <Collapse open={open}>
        <ol className="mt-1 ml-1.5 flex flex-col border-l border-line pl-2.5">
          {block.calls.map((call) => (
            <ToolCallRow key={call.id} call={call} />
          ))}
        </ol>
      </Collapse>
    </div>
  );
}
