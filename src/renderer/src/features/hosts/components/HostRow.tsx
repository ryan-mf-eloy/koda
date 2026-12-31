import { ChevronRight, MoreHorizontal } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Collapsible,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  Timestamp,
} from '@/design-system/primitives';
import type { HostDetailView, HostView } from '@/services';
import { cn } from '@/shared/lib/cn';
import { translateMessage } from '@/shared/i18n/translate-message';
import { hostState, isMoving, type HostAnswer } from '../lib/state';
import { useHostLink } from '../hooks/use-host-actions';
import { HostDetails } from './HostDetails';
import { HostDot } from './HostDot';
import { HostNotice } from './HostNotice';
import { useSandboxText } from './SandboxLabel';

export type HostAction = HostAnswer | 'archive' | 'forget';
export interface HostRowProps {
  host: HostView;
  onAction: (action: HostAction, host: HostView) => void;
  autonomy: (host: HostDetailView) => ReactNode;
}

/** One host over SSH: what it is, how it is doing, and what can be done with it. */
export function HostRow({ host, onAction, autonomy }: HostRowProps) {
  const { t } = useTranslation('hosts');
  const id = useId();
  const [open, setOpen] = useState(false);
  const link = useHostLink(host, (question) => onAction(question, host));
  const state = hostState(host);
  const sandbox = useSandboxText(host.sandbox);
  const up = state === 'online';
  const working = link.pending || isMoving(state);
  return (
    <li data-host={host.id} aria-labelledby={id} className="@container flex flex-col gap-2 py-3">
      <div className="flex flex-col items-start gap-2 @md:flex-row @md:items-center @md:gap-4">
        <div className="flex w-full min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex min-w-0 items-center gap-2 text-sm text-fg">
            <HostDot host={host} />
            <span id={id} className="truncate">
              {host.name}
            </span>
            <span className="shrink-0 text-xs text-fg-muted">{t(`state.${state}`)}</span>
          </p>
          <p className="text-xs wrap-anywhere text-fg-muted">
            {host.address ?? t('addressFromConfig')} ·{' '}
            {host.platform === 'windows' ? `${t('platform.windows')} · ` : null}
            {sandbox}
            {!up && host.lastSeenAt ? (
              <>
                {' '}
                · {t('lastSeen')} <Timestamp date={host.lastSeenAt} />
              </>
            ) : null}
            {host.activeRuns ? ` · ${t('activeRuns', { count: host.activeRuns })}` : null}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {up || working ? (
            <Button
              size="sm"
              variant="ghost"
              aria-label={t(up ? 'disconnectOf' : 'cancelOf', { name: host.name })}
              onClick={link.disconnect}
            >
              {t(up ? 'disconnect' : 'common:actions.cancel')}
            </Button>
          ) : state === 'blocked' ? null : (
            <Button
              size="sm"
              variant="secondary"
              aria-label={t('connectOf', { name: host.name })}
              onClick={link.connect}
            >
              {t('connect')}
            </Button>
          )}
          <Menu
            align="end"
            trigger={
              <IconButton size="sm" label={t('menuOf', { name: host.name })}>
                <MoreHorizontal strokeWidth={1.75} />
              </IconButton>
            }
          >
            <MenuItem onSelect={() => onAction('edit', host)}>{t('edit')}</MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={() => onAction('archive', host)}>{t('archive')}</MenuItem>
            <MenuItem tone="danger" onSelect={() => onAction('forget', host)}>
              {t('forget')}
            </MenuItem>
          </Menu>
        </div>
      </div>
      <HostNotice
        host={host}
        onAnswer={(answer) => (answer === 'later' ? link.disconnect() : onAction(answer, host))}
      />
      {link.error && !host.error ? (
        <p role="alert" className="text-xs text-danger">
          {translateMessage({ key: link.error })}
        </p>
      ) : null}
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        trigger={
          <button
            type="button"
            aria-label={t('detailsOf', { name: host.name })}
            className="flex items-center gap-1 rounded-sm text-xs text-fg-secondary outline-none hover:text-fg focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ChevronRight
              strokeWidth={1.75}
              className={cn(
                'size-3.5 transition-transform duration-(--duration-base)',
                open && 'rotate-90',
              )}
            />
            {t('details')}
          </button>
        }
      >
        {open ? <HostDetails host={host} autonomy={autonomy} /> : null}
      </Collapsible>
    </li>
  );
}
