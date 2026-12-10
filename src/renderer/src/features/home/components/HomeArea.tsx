import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Reveal } from '@/design-system/motion';
import { cn } from '@/shared/lib/cn';

export interface HomeAreaProps {
  id: string;
  title: string;
  /** The full screen this area summarises. */
  to: string;
  linkLabel: string;
  /** Position in the grid, for the staggered entrance. */
  index: number;
  children: ReactNode;
  className?: string;
}

/** One quadrant of the home screen: a quiet label, one way into the full screen, the summary. */
export function HomeArea({ id, title, to, linkLabel, index, children, className }: HomeAreaProps) {
  const headingId = `home-${id}`;
  return (
    <Reveal index={index} delay={0.04} className={cn('flex min-w-0', className)}>
      <section
        aria-labelledby={headingId}
        className="flex min-w-0 flex-1 flex-col gap-4 rounded-xl border border-line bg-surface p-5 [@media(min-height:860px)]:gap-5 [@media(min-height:860px)]:p-6"
      >
        <header className="flex h-5 items-center justify-between gap-3">
          <h2 id={headingId} className="text-sm font-medium text-fg-secondary">
            {title}
          </h2>
          <Link
            to={to}
            className={cn(
              '-mr-1.5 inline-flex h-6 items-center gap-1 rounded-sm px-1.5 text-xs text-fg-muted outline-none',
              'transition-colors duration-(--duration-fast) ease-out hover:bg-hover hover:text-fg',
              'focus-visible:ring-2 focus-visible:ring-ring',
            )}
          >
            {linkLabel}
            <ArrowRight aria-hidden strokeWidth={1.75} className="size-3.5" />
          </Link>
        </header>
        {children}
      </section>
    </Reveal>
  );
}
