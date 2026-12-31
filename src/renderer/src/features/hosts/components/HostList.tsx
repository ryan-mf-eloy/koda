import { Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Skeleton } from '@/design-system/primitives';
import type { HostDetailView, HostView } from '@/services';
import { HostDialog } from '../dialogs/HostDialog';
import { HostKeyDialog } from '../dialogs/HostKeyDialog';
import { ProxyCommandDialog } from '../dialogs/ProxyCommandDialog';
import { RemoveHostDialog } from '../dialogs/RemoveHostDialog';
import { SignInPrompt } from '../dialogs/SignInPrompt';
import { hostState, isMoving } from '../lib/state';
import { LOCAL_HOST, useHosts } from '../hooks/use-hosts';
import { HostDot } from './HostDot';
import { HostNotice } from './HostNotice';
import { HostRow, type HostAction } from './HostRow';

/**
 * "Run on its own" (L24b §5.33) uses the devices of remote access, so the page brings it with it.
 */
export interface HostAutonomySlots {
  details: (host: HostDetailView) => ReactNode;
  reenable: (id: string, onClose: () => void) => ReactNode;
  giveUp: (host: HostView, onClose: () => void) => ReactNode;
}

/** The hosts of Settings → Hosts with every dialog that they open (L24b §9). */
export function HostList({ autonomy }: { autonomy: HostAutonomySlots }) {
  const { t } = useTranslation('hosts');
  const { query, all, hosts } = useHosts();
  const [asked, setAsked] = useState<{ action: HostAction; id: string }>();
  const [open, setOpen] = useState(false);
  const act = (action: HostAction, { id }: HostView) => {
    setAsked({ action, id });
    setOpen(true);
  };
  if (!all || !hosts)
    return query.status === 'loading' ? (
      <Skeleton lines={3} className="py-3" />
    ) : (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-2 py-3 text-sm text-fg-secondary"
      >
        {t(query.status === 'unavailable' ? 'unavailable' : 'listFailed')}
        <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
          {t('retry')}
        </Button>
      </div>
    );
  const remote = hosts.filter(({ id }) => id !== LOCAL_HOST);
  const owed = all.filter((host) => host.archivedAt && host.cleanupPending);
  // The row can change while its dialog is open, so the dialog reads it again.
  const target = asked && all.find(({ id }) => id === asked.id);
  const dialog = target && { host: target, open, onOpenChange: setOpen };
  return (
    <>
      <ul className="flex flex-col divide-y divide-line">
        <li className="flex items-center gap-2 py-3 text-sm text-fg">
          <HostDot host={{ kind: 'local', status: 'online' }} />
          {t('thisComputer')}
        </li>
        {remote.map((host) => (
          <HostRow key={host.id} host={host} onAction={act} autonomy={autonomy.details} />
        ))}
        {owed.map((host) => (
          <li key={host.id} className="flex flex-col gap-1 py-3">
            <span className="text-sm text-fg-muted">{t('removed', { name: host.name })}</span>
            <HostNotice host={host} onAnswer={(answer) => act(answer, host)} />
          </li>
        ))}
      </ul>
      {remote.length === 0 ? <p className="py-3 text-xs text-fg-muted">{t('empty')}</p> : null}
      {remote
        .filter((host) => isMoving(hostState(host)) || hostState(host) === 'needs_user')
        .map((host) => (
          <SignInPrompt key={host.id} host={host} />
        ))}
      {dialog && (asked.action === 'trust' || asked.action === 'changed-key') ? (
        <HostKeyDialog {...dialog} />
      ) : null}
      {dialog && asked.action === 'proxy' ? <ProxyCommandDialog {...dialog} /> : null}
      {dialog && (asked.action === 'archive' || asked.action === 'forget') ? (
        <RemoveHostDialog {...dialog} what={asked.action} />
      ) : null}
      {dialog && asked.action === 'reenable' && open
        ? autonomy.reenable(target.id, () => setOpen(false))
        : null}
      {dialog && asked.action === 'give-up' && open
        ? autonomy.giveUp(target, () => setOpen(false))
        : null}
      {dialog && asked.action === 'edit' && open ? (
        <HostDialog key={target.id} host={target} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

/** Opens the dialog for a new host. */
export function AddHostButton() {
  const { t } = useTranslation('hosts');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        icon={<Plus strokeWidth={1.75} />}
        onClick={() => setOpen(true)}
      >
        {t('add')}
      </Button>
      {open ? <HostDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}
