import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EgressHost } from './types';
import { Button, IconButton } from '@/design-system/primitives';
import { useCommand, usePagedQuery } from '@/services';
import { SettingGroup } from '../components/SettingGroup';
import { useAgentRows } from '../lib/use-agent-rows';
import { useDialogTrigger } from '../lib/use-dialog-trigger';
import { AddHostDialog } from './AddHostDialog';
import { GroupNotice } from './GroupNotice';

/** The hosts that commands may reach from inside the sandbox, with their class (L09 §5.11). */
export function HostsGroup() {
  const { t } = useTranslation('settings');
  const hosts = usePagedQuery('guardrails.egress', {});
  const agents = useAgentRows() ?? [];
  const remove = useCommand('guardrails.removeEgressHost');
  const [adding, setAdding] = useState({ open: false, turn: 0 });
  const addButton = useDialogTrigger(adding.open);

  const owner = (row: EgressHost) => {
    if (row.scope === 'global') return undefined;
    if (row.scope === 'repo') return t('safety.hosts.oneProject');
    return agents.find(({ id }) => id === row.scopeId)?.view.name ?? t('safety.unknownAgent');
  };
  const drop = (row: EgressHost) =>
    void remove.run({
      host: row.host,
      class: row.class,
      scope: row.scope,
      ...(row.scopeId ? { scopeId: row.scopeId } : {}),
    });

  return (
    <>
      <SettingGroup
        id="egressHosts"
        description={t('safety.hosts.intro')}
        action={
          hosts.status === 'ready' ? (
            <Button
              ref={addButton}
              size="sm"
              variant="secondary"
              icon={<Plus strokeWidth={1.75} />}
              onClick={() => setAdding(({ turn }) => ({ open: true, turn: turn + 1 }))}
            >
              {t('safety.hosts.add')}
            </Button>
          ) : null
        }
      >
        <GroupNotice query={hosts}>
          {hosts.items.length === 0 ? (
            <p className="py-4 text-sm text-fg-muted">{t('safety.hosts.empty')}</p>
          ) : (
            <ul aria-label={t('groups.egressHosts')} className="flex flex-col py-2">
              {hosts.items.map((row) => (
                <li
                  key={`${row.scope}:${row.scopeId ?? ''}:${row.host}`}
                  className="flex min-h-control-md items-center gap-3"
                  data-host={row.host}
                >
                  <span className="min-w-0 flex-1 font-mono text-xs break-all text-fg">
                    {row.host}
                  </span>
                  <span className="text-xs text-fg-muted">
                    {[owner(row), t(`safety.hosts.class.${row.class}`)].filter(Boolean).join(' · ')}
                  </span>
                  <IconButton
                    size="sm"
                    label={t('list.remove', { item: row.host })}
                    disabled={remove.state === 'pending'}
                    onClick={() => drop(row)}
                  >
                    <X strokeWidth={1.75} />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          {hosts.hasMore ? (
            <div className="py-3">
              <Button size="sm" variant="ghost" onClick={() => void hosts.fetchNext()}>
                {t('safety.more')}
              </Button>
            </div>
          ) : null}
        </GroupNotice>
      </SettingGroup>
      <AddHostDialog
        key={adding.turn}
        agents={agents}
        open={adding.open}
        onOpenChange={(open) => setAdding((now) => ({ ...now, open }))}
      />
    </>
  );
}
