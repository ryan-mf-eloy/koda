import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AgentPermissions, PermissionMode } from '@/domain';
import { permissionModeIcons as modeIcon } from '@/design-system/icons';
import { Button, RadioGroup, Switch } from '@/design-system/primitives';
import { RuntimeGuarantee, usePermissionGate } from '@/features/providers';
import { BrowserProfileSelect } from './BrowserProfileSelect';
import { ExternalAccess } from './ExternalAccess';
import { permissionModes, permissionSwitches } from '../lib/permissions';
import { useDraft } from '../store/draft-context';
import { SectionFrame } from './SectionFrame';
import { SettingRow } from './SettingRow';

export function PermissionsSection({
  onCloseAudience,
}: {
  onCloseAudience?: (() => void) | undefined;
}) {
  const { t } = useTranslation('agents');
  const agent = useDraft((state) => state.draft);
  const { permissions } = agent;
  const saved = useDraft((state) => state.original);
  const update = useDraft((state) => state.update);
  const dirty = saved.modelId !== agent.modelId || saved.credentialId !== agent.credentialId;
  const patch = (next: Partial<AgentPermissions>) =>
    update((current) => ({ ...current, permissions: { ...current.permissions, ...next } }));
  const gate = usePermissionGate(
    { agentId: agent.coreId },
    permissions.mode,
    (mode) => patch({ mode }),
    dirty,
  );

  return (
    <SectionFrame section="permissions">
      <RuntimeGuarantee policy={gate.policy} />
      {gate.dialog}
      {gate.needsReview && (
        <Button variant="secondary" size="sm" onClick={() => gate.choose('full-access')}>
          {t('providers:policy.title')}
        </Button>
      )}
      <RadioGroup<PermissionMode>
        variant="card"
        aria-label={t('permissions.mode')}
        value={permissions.mode}
        onValueChange={gate.choose}
        className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        options={permissionModes.map((mode) => {
          const Icon = modeIcon[mode];
          return {
            value: mode,
            disabled: !!gate.reason(mode),
            icon: (
              <Icon
                strokeWidth={1.75}
                className={mode === 'full-access' ? 'text-warning' : undefined}
              />
            ),
            label: t(`permissions.modes.${mode}.label`),
            description: gate.reason(mode) ?? t(`permissions.modes.${mode}.description`),
          };
        })}
      />
      {permissions.mode === 'full-access' ? (
        <p className="-mt-3 flex items-start gap-2 rounded-lg border border-warning-line bg-warning-soft px-3 py-2.5 text-sm text-fg">
          <TriangleAlert strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-warning" />
          {t('permissions.fullAccessWarning')}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t('permissions.sensitive')}</h3>
        <div className="divide-y divide-line rounded-lg border border-line bg-surface">
          {permissionSwitches.map((key) => (
            <SettingRow
              key={key}
              title={t(`permissions.switches.${key}.label`)}
              description={t(`permissions.switches.${key}.description`)}
              control={
                <Switch
                  checked={permissions[key]}
                  onCheckedChange={(value) => patch({ [key]: value })}
                  aria-label={t(`permissions.switches.${key}.label`)}
                />
              }
            />
          ))}
        </div>
        <p className="text-xs text-fg-muted">
          {t(
            gate.policy.view?.runtime === 'native'
              ? 'permissions.stillAsks'
              : 'permissions.cliLimits',
          )}
        </p>
      </div>

      <BrowserProfileSelect
        value={agent.browserProfile}
        onChange={(browserProfile) => update((current) => ({ ...current, browserProfile }))}
      />

      <ExternalAccess
        onCloseAudience={onCloseAudience}
        policy={gate.policy}
        agent={agent}
        dirty={dirty}
        patch={(next) => update((current) => ({ ...current, ...next }))}
      />
    </SectionFrame>
  );
}
