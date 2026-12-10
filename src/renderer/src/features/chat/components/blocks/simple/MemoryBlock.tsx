import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/lib/cn';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';

export interface MemoryBlockProps {
  block: BlockOf<'memory'>;
}

/** Quiet violet line: "Saved to memory — …" with Undo (and Save again after undoing). */
export function MemoryBlock({ block }: MemoryBlockProps) {
  const { t } = useBlocksT();
  const [saved, setSaved] = useState(true);
  return (
    <div className="flex min-h-7 items-center gap-2 text-sm" aria-live="polite">
      <Sparkles
        strokeWidth={1.75}
        aria-hidden
        className={cn('size-3.5 shrink-0', saved ? 'text-ai' : 'text-fg-faint')}
      />
      <p className="min-w-0 truncate">
        <span className={cn('font-medium', saved ? 'text-ai' : 'text-fg-muted')}>
          {saved ? t('memory.saved') : t('memory.removed')}
        </span>
        <span className="text-fg-muted"> — </span>
        <span className={cn(saved ? 'text-fg-secondary' : 'text-fg-muted line-through')}>
          {block.text}
        </span>
      </p>
      <button
        type="button"
        onClick={() => setSaved((value) => !value)}
        className="shrink-0 rounded-sm px-1.5 text-xs font-medium text-fg-muted transition-colors duration-(--duration-fast) hover:bg-hover hover:text-fg"
      >
        {saved ? t('common:actions.undo') : t('memory.saveAgain')}
      </button>
    </div>
  );
}
