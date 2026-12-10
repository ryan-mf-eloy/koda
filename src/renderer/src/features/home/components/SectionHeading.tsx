import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/shared/lib/cn';
import { quietLink } from '../lib/styles';

export interface SectionHeadingProps {
  id: string;
  title: string;
  /**
   * Short counts next to the title ("2 need you", "3 in progress"). Each one stays whole: when
   * they don't fit on one line they wrap under each other instead of being cut.
   */
  detail?: string[];
  /** The full screen this section summarises. */
  to: string;
  linkLabel: string;
}

/** `Tasks  2 need you · 3 in progress        Open tasks →` — a label and one way in. */
export function SectionHeading({ id, title, detail, to, linkLabel }: SectionHeadingProps) {
  return (
    <header className="flex min-h-6 items-start gap-3">
      <h2 id={id} className="shrink-0 text-sm leading-6 font-semibold text-fg">
        {title}
      </h2>
      {detail?.length ? (
        <p className="flex min-w-0 flex-1 flex-wrap gap-x-1 py-1 text-xs text-fg-muted">
          {detail.map((item, index) => (
            <span key={item} className="whitespace-nowrap">
              {item}
              {index < detail.length - 1 ? ' ·' : null}
            </span>
          ))}
        </p>
      ) : null}
      <Link
        to={to}
        className={cn(
          quietLink,
          'ml-auto inline-flex shrink-0 items-center gap-1 py-1 text-xs text-fg-muted',
        )}
      >
        {linkLabel}
        <ArrowRight aria-hidden strokeWidth={1.75} className="size-3.5" />
      </Link>
    </header>
  );
}
