import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { MascotLoader } from '@/design-system/mascots';
import { Badge, Button, type BadgeTone } from '@/design-system/primitives';

export interface SummaryItem {
  id: string;
  icon: ReactNode;
  name: string;
  detail?: string;
  status: { tone: BadgeTone; label: string };
}

const healthy = (item: SummaryItem) => item.status.tone === 'success';

export interface SummaryListProps {
  items?: SummaryItem[];
  linkTo: string;
  linkLabel: string;
}

/**
 * Compact list of connected things (providers, integrations): logo, name, one line of detail and
 * a quiet status, with a link to manage them.
 */
export function SummaryList({ items, linkTo, linkLabel }: SummaryListProps) {
  return (
    <div className="flex flex-col gap-1 pb-1">
      {items
        ? items.map((item) => (
            <div key={item.id} className="flex h-10 items-center gap-3">
              <span className="flex size-5 shrink-0 items-center justify-center text-fg">
                {item.icon}
              </span>
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate text-sm text-fg">{item.name}</span>
                {item.detail ? (
                  <span className="truncate text-xs text-fg-muted">{item.detail}</span>
                ) : null}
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
        : [<MascotLoader key="loading" variant="inline" className="py-2" />]}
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
