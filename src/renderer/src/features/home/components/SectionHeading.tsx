import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/shared/lib/cn';
import { quietLink } from '../lib/styles';

export interface SectionHeadingProps {
  id: string;
  title: string;
  /** A short line of counts next to the title. */
  detail?: ReactNode;
  /** The full screen this section summarises. */
  to: string;
  linkLabel: string;
}

/** `Tasks  2 need you · 3 in progress        Open tasks →` — a label and one way in. */
export function SectionHeading({ id, title, detail, to, linkLabel }: SectionHeadingProps) {
  return (
    <header className="flex h-6 items-center gap-3">
      <h2 id={id} className="shrink-0 text-sm font-semibold text-fg">
        {title}
      </h2>
      {detail ? <p className="min-w-0 flex-1 truncate text-xs text-fg-muted">{detail}</p> : null}
      <Link
        to={to}
        className={cn(
          quietLink,
          'ml-auto inline-flex shrink-0 items-center gap-1 text-xs text-fg-muted',
        )}
      >
        {linkLabel}
        <ArrowRight aria-hidden strokeWidth={1.75} className="size-3.5" />
      </Link>
    </header>
  );
}
