import type { ArtifactType } from '@/domain';
import { cn } from '@/shared/lib/cn';

const widths = ['w-full', 'w-11/12', 'w-full', 'w-4/5', 'w-full', 'w-2/3', 'w-11/12', 'w-3/4'];

export interface PaperThumbProps {
  type: Extract<ArtifactType, 'document' | 'pdf' | 'markdown'>;
}

/** A sheet of paper with a heading and text lines; PDFs get an image block, markdown a list. */
export function PaperThumb({ type }: PaperThumbProps) {
  return (
    <div className="flex h-full items-end justify-center px-[14%] pt-[10%]">
      <div className="flex h-full w-full flex-col gap-[5%] rounded-t-[6%] border border-b-0 border-line bg-raised p-[10%] shadow-sm">
        <div
          className={cn(
            'h-[7%] w-1/2 shrink-0 rounded-full',
            type === 'markdown' ? 'bg-fg-muted' : 'bg-fg-secondary',
          )}
        />
        {type === 'pdf' ? (
          <div className="h-[26%] w-full shrink-0 rounded-[4px] bg-danger-soft" />
        ) : null}
        {widths.slice(0, type === 'pdf' ? 4 : 7).map((width, i) => (
          <div key={i} className="flex h-[4%] shrink-0 items-center gap-[6%]">
            {type === 'markdown' && i > 1 && i < 5 ? (
              <span className="aspect-square h-full shrink-0 rounded-full bg-fg-muted" />
            ) : null}
            <span className={cn('h-full rounded-full bg-fg-faint', widths[i] ?? width)} />
          </div>
        ))}
      </div>
    </div>
  );
}
