import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { MascotLoader } from '@/design-system/mascots';
import { Badge, Button, ComingSoon, type BadgeTone } from '@/design-system/primitives';

export interface SummaryItem {
  id: string;
  icon: ReactNode;
  name: string;
  detail?: string;
  /** Extra quiet lines under the detail (e.g. which Git profiles use an account). */
  notes?: string[];
  status: { tone: BadgeTone; label: string };
}

const healthy = (item: SummaryItem) => item.status.tone === 'success';

export interface SummaryListProps {
  items?: SummaryItem[];
  /** The Core does not serve the list yet: "Coming soon" instead of the loader. */
  unavailable?: boolean;
  linkTo: string;
  linkLabel: string;
}

/**
 * Compact list of connected things (providers, integrations): logo, name, one line of detail and
 * a quiet status, with a link to manage them.
 */
export function SummaryList({ items, unavailable, linkTo, linkLabel }: SummaryListProps) {
  return (
    <div className="flex flex-col gap-1 pb-1">
      {unavailable ? (
        <ComingSoon />
      ) : items ? (
        items.map((item) => (
          <div key={item.id} className="flex min-h-10 items-center gap-3 py-1">
            <span className="flex size-5 shrink-0 items-center justify-center text-fg">
              {item.icon}
            </span>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-sm text-fg">{item.name}</span>
              {item.detail ? (
                <span className="truncate text-xs text-fg-muted">{item.detail}</span>
              ) : null}
              {item.notes?.map((note) => (
                <span key={note} className="truncate text-xs text-fg-muted">
                  {note}
                </span>
              ))}
            </span>
            {/* Healthy is the normal case: plain text. Only problems get a coloured dot. */}
            <Badge
              tone={healthy(item) ? 'neutral' : item.status.tone}
              dot={!healthy(item)}
              size="sm"
              className={healthy(item) ? 'text-fg-muted' : undefined}
            >
              {item.status.label}
            </Badge>
          </div>
        ))
      ) : (
        <MascotLoader variant="inline" className="py-2" />
      )}
      <div className="pt-2">
        <Button
          asChild
          size="sm"
          variant="secondary"
          iconRight={<ArrowUpRight strokeWidth={1.75} className="size-3.5" />}
        >
          <Link to={linkTo}>{linkLabel}</Link>
        </Button>
      </div>
    </div>
  );
}
