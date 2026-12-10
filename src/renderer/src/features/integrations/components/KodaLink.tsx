import type { ReactNode } from 'react';
import { Mascot } from '@/design-system/mascots';

export interface KodaLinkProps {
  /** The thing being linked to Koda (usually a `BrandTile`). */
  children: ReactNode;
  /** Animated dashes while connecting. */
  active?: boolean;
}

const koda = { seed: 'koda', shape: 'circle', hue: 'iris', accessory: 'none' } as const;

/** Koda's mascot and an integration joined by a dotted line. */
export function KodaLink({ children, active = false }: KodaLinkProps) {
  return (
    <div className="flex items-center justify-center gap-3 py-1" aria-hidden>
      <span className="flex size-11 items-center justify-center rounded-lg border border-line bg-raised">
        <Mascot spec={koda} mood={active ? 'working' : 'idle'} size={30} animated={active} />
      </span>
      <span className="flex items-center gap-1">
        {[0, 1, 2, 3, 4].map((index) => (
          <span
            key={index}
            className={
              active
                ? 'size-1 animate-pulse rounded-full bg-fg-muted'
                : 'size-1 rounded-full bg-line-strong'
            }
            style={active ? { animationDelay: `${index * 120}ms` } : undefined}
          />
        ))}
      </span>
      {children}
    </div>
  );
}
