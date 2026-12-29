import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, ConfirmDialog, Timestamp } from '@/design-system/primitives';
import { useCommand, useDataLayer, useQuery } from '@/services';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { useAgentRows } from '../lib/use-agent-rows';
import { GroupNotice } from './GroupNotice';

/**
 * Stops every agent at once, from any device. Only this computer releases, and that starts nothing
 * again (L09 §5.16).
 */
export function KillSwitchGroup() {
  const { t } = useTranslation('settings');
  const state = useQuery('guardrails.state', {});
  const engage = useCommand('guardrails.engageKillSwitch');
  const release = useCommand('guardrails.releaseKillSwitch');
  const agents = useAgentRows() ?? [];
  const local = useDataLayer().target !== 'pwa';
  const [asking, setAsking] = useState(false);
  const on = state.data?.killSwitch.engaged === true;
  const runs = useQuery('runs.listActive', {}, { enabled: on });
  const names = [
    ...new Set(
      (runs.data?.items ?? [])
        .filter((run) => run.state === 'paused')
        .map((run) => agents.find(({ id }) => id === run.agentId)?.view.name)
        .filter((name) => name !== undefined),
    ),
  ];
  const since = state.data?.killSwitch.engagedAt;

  return (
    <SettingGroup id="killSwitch" tone={on ? 'danger' : 'default'}>
      <GroupNotice query={state}>
        <SettingRow
          id="killSwitch"
          below={
            on ? (
              <p className="flex items-center gap-2 text-xs text-fg-muted">
                <Badge size="sm" dot tone="danger">
                  {t('safety.kill.on')}
                </Badge>
                {since ? <Timestamp date={since} /> : null}
              </p>
            ) : null
          }
        >
          {on ? (
            <Button size="sm" variant="secondary" disabled={!local} onClick={() => setAsking(true)}>
              {t('safety.kill.release')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="danger"
              loading={engage.state === 'pending'}
              onClick={() => void engage.run({})}
            >
              {t('safety.kill.engage')}
            </Button>
          )}
        </SettingRow>
      </GroupNotice>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="neutral"
        title={t('safety.kill.askTitle')}
        description={
          names.length
            ? t('safety.kill.askPaused', { names: names.join(', ') })
            : t('safety.kill.askNone')
        }
        confirmLabel={t('safety.kill.release')}
        cancelLabel={t('common:actions.cancel')}
        onConfirm={async () => {
          await release.run({ confirm: true });
        }}
      />
    </SettingGroup>
  );
}
