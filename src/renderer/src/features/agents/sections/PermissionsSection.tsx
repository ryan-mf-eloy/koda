import { Eye, Hand, PencilLine, ShieldAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AgentPermissions, PermissionMode } from '@/domain';
import { RadioGroup, SegmentedControl, Switch } from '@/design-system/primitives';
import { audiences, permissionModes, permissionSwitches } from '../lib/permissions';
import { useDraft } from '../store/draft-context';
import { SectionFrame } from './SectionFrame';
import { SettingRow } from './SettingRow';

const modeIcon: Record<PermissionMode, LucideIcon> = {
  ask: Hand,
  'auto-edit': PencilLine,
  'full-access': ShieldAlert,
  plan: Eye,
};

export function PermissionsSection() {
  const { t } = useTranslation('agents');
  const permissions = useDraft((state) => state.draft.permissions);
  const set = useDraft((state) => state.set);
  const patch = (next: Partial<AgentPermissions>) =>
    set('permissions', { ...permissions, ...next });

  return (
    <SectionFrame section="permissions">
      <RadioGroup<PermissionMode>
        variant="card"
        aria-label={t('permissions.mode')}
        value={permissions.mode}
        onValueChange={(mode) => patch({ mode })}
        className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        options={permissionModes.map((mode) => {
          const Icon = modeIcon[mode];
          return {
            value: mode,
            icon: (
              <Icon
                strokeWidth={1.75}
                className={mode === 'full-access' ? 'text-warning' : undefined}
              />
            ),
            label: t(`permissions.modes.${mode}.label`),
            description: t(`permissions.modes.${mode}.description`),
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
        <p className="text-xs text-fg-muted">{t('permissions.stillAsks')}</p>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t('permissions.audience')}</h3>
        <SegmentedControl<AgentPermissions['audience']>
          value={permissions.audience}
          onValueChange={(audience) => patch({ audience })}
          aria-label={t('permissions.audience')}
          className="self-start"
          options={audiences.map((value) => ({
            value,
            label: t(`permissions.audiences.${value}.label`),
          }))}
        />
        <p className="text-xs text-fg-muted">
          {t(`permissions.audiences.${permissions.audience}.description`)}
        </p>
      </div>
    </SectionFrame>
  );
}
