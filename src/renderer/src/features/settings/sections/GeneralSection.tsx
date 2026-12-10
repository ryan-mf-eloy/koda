import { FolderOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PermissionMode } from '@/domain';
import { usePreferences } from '@/shared/preferences';
import { Button, formatKeys, SegmentedControl, Select, toast } from '@/design-system/primitives';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SettingSwitch } from '../components/SettingSwitch';
import { useSettingsStore, type SettingsValues } from '../lib/settings-store';
import { useSave } from '../lib/use-save';

const LANDING: SettingsValues['landingPage'][] = ['last', 'inbox', 'chat', 'tasks', 'agents'];
const MODES: PermissionMode[] = ['ask', 'auto-edit', 'plan', 'full-access'];
const FOLDERS = ['~/Koda', '~/Projects/acme', '~/Developer/koda-workspace'];

export function GeneralSection() {
  const { t } = useTranslation('settings');
  const save = useSave();
  const s = useSettingsStore();
  const sendWith = usePreferences((p) => p.sendWith);

  return (
    <>
      <SettingGroup id="startup">
        <SettingRow id="launchAtLogin">
          <SettingSwitch
            rowId="launchAtLogin"
            checked={s.launchAtLogin}
            onCheckedChange={(launchAtLogin) => save.settings('launchAtLogin', { launchAtLogin })}
          />
        </SettingRow>
        <SettingRow id="landingPage">
          <Select<SettingsValues['landingPage']>
            className="w-44"
            value={s.landingPage}
            onValueChange={(landingPage) => save.settings('landingPage', { landingPage })}
            options={LANDING.map((value) => ({ value, label: t(`options.landing.${value}`) }))}
            aria-label={t('rows.landingPage.label')}
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup id="conversations">
        <SettingRow id="sendWith">
          <SegmentedControl<'enter' | 'mod-enter'>
            value={sendWith}
            onValueChange={(value) => save.preferences('sendWith', { sendWith: value })}
            options={[
              { value: 'enter', label: formatKeys(['enter']).join('') },
              { value: 'mod-enter', label: formatKeys(['mod', 'enter']).join(' ') },
            ]}
            aria-label={t('rows.sendWith.label')}
          />
        </SettingRow>
        <SettingRow id="confirmClose">
          <SettingSwitch
            rowId="confirmClose"
            checked={s.confirmClose}
            onCheckedChange={(confirmClose) => save.settings('confirmClose', { confirmClose })}
          />
        </SettingRow>
        <SettingRow id="permissionMode">
          <Select<PermissionMode>
            className="w-44"
            value={s.permissionMode}
            onValueChange={(permissionMode) => save.settings('permissionMode', { permissionMode })}
            options={MODES.map((value) => ({
              value,
              label: t(`common:permission.${value}`),
              description: t(`options.permission.${value}`),
            }))}
            aria-label={t('rows.permissionMode.label')}
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup id="workspace">
        <SettingRow
          id="workspaceFolder"
          below={
            <div className="flex h-control-md items-center gap-2 rounded-md border border-line bg-inset px-2.5 font-mono text-xs text-fg-secondary">
              <FolderOpen strokeWidth={1.75} className="size-3.5 shrink-0 text-fg-muted" />
              <span className="truncate">{s.workspaceFolder}</span>
            </div>
          }
        >
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const next = FOLDERS[(FOLDERS.indexOf(s.workspaceFolder) + 1) % FOLDERS.length]!;
              save.settings('workspaceFolder', { workspaceFolder: next });
              toast({ title: t('toasts.folderChanged', { path: next }) });
            }}
          >
            {t('actions.change')}
          </Button>
        </SettingRow>
      </SettingGroup>
    </>
  );
}
