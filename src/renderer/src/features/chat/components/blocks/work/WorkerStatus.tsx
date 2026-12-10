import type { BlockOf } from '../types';
import { cn } from '@/shared/lib/cn';

const tone: Record<BlockOf<'worker'>['event'], string> = {
  started: 'bg-warning',
  update: 'bg-info',
  finished: 'bg-success',
  failed: 'bg-danger',
};

/** Tiny dot on the provider tile: yellow started, blue update, green finished, red failed. */
export function WorkerStatus({ event }: { event: BlockOf<'worker'>['event'] }) {
  return (
    <span
      aria-hidden
      className={cn(
        'absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-canvas',
        tone[event],
      )}
    />
  );
}
