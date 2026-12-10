import { SquareTerminal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TerminalSession } from '@/domain';
import { StatusDot } from '@/design-system/primitives';
import { PopoverSection } from './PopoverSection';
import { Hidden, StatusItem } from './StatusItem';

export interface TerminalsItemProps {
  count: number;
  terminals: (TerminalSession & { worktree: string })[];
  measure?: boolean;
}

/** Terminal count; the popover lists sessions with their working directory. */
export function TerminalsItem({ count, terminals, measure }: TerminalsItemProps) {
  const { t } = useTranslation('statusbar');

  return (
    <StatusItem
      measure={measure}
      align="end"
      popover={
        <PopoverSection title={t('terminals.title')} className="flex flex-col gap-1">
          {terminals.length === 0 ? (
            <p className="text-xs text-fg-muted">{t('terminals.none')}</p>
          ) : null}
          {terminals.map((terminal) => (
            <div key={terminal.id} className="flex items-center gap-2 py-1 text-xs">
              <StatusDot
                tone={terminal.running ? 'success' : 'neutral'}
                label={terminal.running ? t('terminals.running') : t('terminals.idle')}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-fg">{terminal.title}</span>
                <span className="truncate font-mono text-2xs text-fg-muted">{terminal.cwd}</span>
              </span>
              <span className="max-w-24 shrink-0 truncate text-2xs text-fg-muted">
                {terminal.worktree}
              </span>
            </div>
          ))}
        </PopoverSection>
      }
    >
      <SquareTerminal strokeWidth={1.75} />
      <span className="tabular">{count}</span>
      {measure ? null : <Hidden space="before">{t('terminals.unit', { count })}</Hidden>}
    </StatusItem>
  );
}
