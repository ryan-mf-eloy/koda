import type { ReactNode } from 'react';
import type { MascotSpec } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { Mascot } from './Mascot';
import type { MascotSize } from './sizes';

export interface MascotLoaderProps {
  /** Short line under the mascot, e.g. "Loading your workspace…". */
  caption?: ReactNode;
  /** Defaults to Koda's own mascot. */
  spec?: MascotSpec;
  size?: MascotSize;
  className?: string;
}

const kodaSpec: MascotSpec = { seed: 'koda', shape: 'blob', hue: 275, eyes: 'round' };

/** Full-area wait state: a thinking mascot centred in its container. Use for full-page waits only. */
export function MascotLoader({
  caption,
  spec = kodaSpec,
  size = 'xl',
  className,
}: MascotLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn('flex h-full w-full flex-col items-center justify-center gap-4 p-6', className)}
    >
      <Mascot spec={spec} mood="thinking" size={size} />
      {caption ? <p className="text-sm text-fg-muted">{caption}</p> : null}
    </div>
  );
}
