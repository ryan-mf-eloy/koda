import { ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Agent } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { AnimatedNumber, Button, PopoverClose, StatusGlyph } from '@/design-system/primitives';
import { PopoverSection } from './PopoverSection';
import { Hidden, StatusItem } from './StatusItem';

export interface PendingDecision {
  id: string;
  title: string;
  detail?: string;
  href: string;
  agent?: Agent;
}

export interface NeedsYouItemProps {
  pending: PendingDecision[];
  /** The snapshot's count (the list is only the first rows of it). */
  count: number;
  measure?: boolean;
}

/** Amber `? 2` — only rendered when something is waiting on the user. */
export function NeedsYouItem({ pending, count, measure }: NeedsYouItemProps) {
  const { t } = useTranslation('statusbar');
  const navigate = useNavigate();
  const more = count - pending.length;

  return (
    <StatusItem
      measure={measure}
      tone="warning"
      popover={
        <PopoverSection
          title={t('needsYou.title')}
          className="flex flex-col gap-0.5 px-1.5 pb-1.5"
          footer={
            <PopoverClose asChild>
              <Button size="sm" variant="ghost" onClick={() => navigate('/inbox')}>
                {t('needsYou.inbox')}
              </Button>
            </PopoverClose>
          }
        >
          {pending.map((item) => (
            <PopoverClose asChild key={item.id}>
              <button
                type="button"
                onClick={() => navigate(item.href)}
                className="group flex items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left outline-none hover:bg-hover focus-visible:bg-hover"
              >
                {item.agent ? (
                  <AgentAvatar agent={item.agent} size="sm" ringClassName="ring-overlay" />
                ) : (
                  <StatusGlyph status="needs-you" size={16} />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm text-fg">{item.title}</span>
                  {item.detail ? (
                    <span className="truncate text-xs text-fg-muted">{item.detail}</span>
                  ) : null}
                </span>
                <ArrowUpRight
                  strokeWidth={1.75}
                  aria-label={t('needsYou.open')}
                  className="size-3.5 shrink-0 text-fg-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                />
              </button>
            </PopoverClose>
          ))}
          {more > 0 ? (
            <p className="px-1.5 pt-1 text-xs text-fg-muted tabular">
              {t('needsYou.more', { count: more })}
            </p>
          ) : null}
        </PopoverSection>
      }
    >
      <StatusGlyph status="needs-you" size={14} />
      {measure ? <span className="tabular">{count}</span> : <AnimatedNumber value={count} />}
      {measure ? null : <Hidden space="before">{t('needsYou.suffix', { count })}</Hidden>}
    </StatusItem>
  );
}
