import { ChevronRight, MessageSquare, Inbox } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Automation, AutomationRun } from '@/domain';
import { collapse, useVariants } from '@/design-system/motion';
import { cn } from '@/shared/lib/cn';
import { formatCost, formatDuration, formatRelative, formatTokens } from '@/shared/lib/format';
import { runCost } from '../lib/stats';
import { LiveTimer } from './LiveTimer';
import { RunStatusGlyph } from './RunStatusGlyph';

export interface RunItemProps {
  run: AutomationRun;
  automation: Automation;
  conversationId?: string;
  expanded: boolean;
  onToggle: () => void;
}

/** One run: status, started, duration, tokens, cost, summary; expands to its output. */
export function RunItem({ run, automation, conversationId, expanded, onToggle }: RunItemProps) {
  const { t, i18n } = useTranslation('automations');
  const variants = useVariants(collapse);
  const running = run.status === 'running';
  const cost = runCost(run);
  const destination = automation.destination;

  return (
    <div className={cn('rounded-md', expanded && 'bg-hover')}>
      <button
        type="button"
        aria-expanded={expanded}
        disabled={running}
        onClick={onToggle}
        className="grid h-9 w-full grid-cols-[14px_56px_56px_56px_60px_minmax(0,1fr)_14px] items-center gap-3 rounded-md px-2 text-left text-xs outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring disabled:hover:bg-transparent"
      >
        <RunStatusGlyph status={run.status} size={13} />
        <span className="text-fg-secondary tabular">
          {formatRelative(run.startedAt, new Date(), i18n.language)}
        </span>
        <span className="text-fg-muted tabular">
          {running ? (
            <LiveTimer since={run.startedAt} className="text-warning" />
          ) : run.durationSeconds === null ? (
            '—'
          ) : (
            formatDuration(run.durationSeconds)
          )}
        </span>
        <span className="text-fg-muted tabular">
          {running || run.tokens === null ? '—' : formatTokens(run.tokens, i18n.language)}
        </span>
        <span className="text-fg-muted tabular">
          {running || cost === null ? '—' : formatCost(cost, i18n.language)}
        </span>
        <span className={cn('truncate', running ? 'text-fg-muted' : 'text-fg')}>
          {running ? t('run.running') : run.summary}
        </span>
        {running ? (
          <span />
        ) : (
          <ChevronRight
            strokeWidth={1.75}
            aria-hidden
            className={cn(
              'size-3.5 text-fg-faint transition-transform duration-(--duration-base)',
              expanded && 'rotate-90',
            )}
          />
        )}
      </button>
      <AnimatePresence initial={false}>
        {expanded ? (
          <motion.div
            key="output"
            variants={variants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-2 px-2 pt-1 pb-3">
              <div className="rounded-md bg-inset px-3 py-2.5 font-mono text-xs leading-5 whitespace-pre-wrap text-fg-secondary">
                {run.summary}
              </div>
              <div className="flex items-center gap-3 text-xs text-fg-muted">
                <span>
                  {t('detail.started', {
                    time: new Intl.DateTimeFormat(i18n.language, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(new Date(run.startedAt)),
                  })}
                </span>
                <span>
                  {t('detail.tokens', { value: run.tokens?.toLocaleString(i18n.language) ?? '—' })}
                </span>
                <span className="flex-1" />
                {destination.kind === 'conversation' && conversationId ? (
                  <Link
                    to={`/chat/${conversationId}`}
                    className="inline-flex items-center gap-1 font-medium text-fg-secondary hover:text-fg"
                  >
                    <MessageSquare strokeWidth={1.75} className="size-3.5" />
                    {t('detail.openConversation')}
                  </Link>
                ) : destination.kind === 'inbox' ? (
                  <Link
                    to="/inbox"
                    className="inline-flex items-center gap-1 font-medium text-fg-secondary hover:text-fg"
                  >
                    <Inbox strokeWidth={1.75} className="size-3.5" />
                    {t('detail.openInbox')}
                  </Link>
                ) : null}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
