import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Badge, Button, Skeleton, type BadgeTone } from '@/design-system/primitives';

export interface SummaryItem {
  id: string;
  icon: ReactNode;
  name: string;
  detail?: string;
  status: { tone: BadgeTone; label: string };
}

export interface SummaryListProps {
  items?: SummaryItem[];
  linkTo: string;
  linkLabel: string;
}

/** Compact list of connected things (providers, integrations) with a link to manage them. */
export function SummaryList({ items, linkTo, linkLabel }: SummaryListProps) {
  return (
    <div className="flex flex-col gap-1 pb-1">
      {items
        ? items.map((item) => (
            <div key={item.id} className="flex h-10 items-center gap-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-hover text-fg">
                {item.icon}
              </span>
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate text-sm text-fg">{item.name}</span>
                {item.detail ? (
                  <span className="truncate text-xs text-fg-muted">{item.detail}</span>
                ) : null}
              </span>
              <Badge tone={item.status.tone} dot size="sm">
                {item.status.label}
              </Badge>
            </div>
          ))
        : [0, 1, 2].map((i) => <Skeleton key={i} className="my-2 h-6" />)}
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
