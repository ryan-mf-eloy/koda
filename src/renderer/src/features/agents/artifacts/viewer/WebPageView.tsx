import { Lock } from 'lucide-react';
import type { ArtifactDocBlock } from '@/domain';
import { DocBlocks } from './DocBlocks';

export interface WebPageViewProps {
  url: string;
  blocks: ArtifactDocBlock[];
}

/** A web page in a quiet browser frame. */
export function WebPageView({ url, blocks }: WebPageViewProps) {
  return (
    <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto bg-inset p-6">
      <div className="flex w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-line bg-raised shadow-md">
        <div className="flex h-9 items-center gap-2 border-b border-line bg-surface px-3">
          <span className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-fg-faint" />
            <span className="size-2.5 rounded-full bg-fg-faint" />
            <span className="size-2.5 rounded-full bg-fg-faint" />
          </span>
          <span className="mx-auto flex h-6 max-w-md min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md bg-inset px-3 text-xs text-fg-muted">
            <Lock strokeWidth={1.75} className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{url}</span>
          </span>
        </div>
        <div className="flex min-h-96 flex-col items-center justify-center gap-6 px-10 py-16 text-center">
          <DocBlocks blocks={blocks} className="items-center [&_ol]:text-left" />
        </div>
      </div>
    </div>
  );
}
