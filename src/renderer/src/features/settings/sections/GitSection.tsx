import { FolderOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Input, Select } from '@/design-system/primitives';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SettingSwitch } from '../components/SettingSwitch';
import { ProfilesGroup } from '../profiles/ProfilesGroup';
import { useSettingsStore, type SettingsValues } from '../lib/settings-store';
import { useSave } from '../lib/use-save';

const FETCH: SettingsValues['autoFetch'][] = ['off', '5m', '15m', '60m'];

export function GitSection() {
  const { t } = useTranslation('settings');
  const save = useSave();
  const s = useSettingsStore();

  return (
    <>
      <ProfilesGroup />

      <SettingGroup id="branches">
        <SettingRow id="branchPrefix" htmlFor="setting-branch-prefix">
          <Input
            id="setting-branch-prefix"
            className="font-mono"
            containerClassName="w-44"
            value={s.branchPrefix}
            onChange={(e) => save.settings('branchPrefix', { branchPrefix: e.target.value })}
            spellCheck={false}
          />
        </SettingRow>
        <SettingRow id="autoFetch">
          <Select<SettingsValues['autoFetch']>
            className="w-44"
            value={s.autoFetch}
            onValueChange={(autoFetch) => save.settings('autoFetch', { autoFetch })}
            options={FETCH.map((value) => ({ value, label: t(`options.fetch.${value}`) }))}
            aria-label={t('rows.autoFetch.label')}
          />
        </SettingRow>
        <SettingRow id="worktreePath" htmlFor="setting-worktree-path">
          <Input
            id="setting-worktree-path"
            className="font-mono text-xs"
            containerClassName="w-60"
            leading={<FolderOpen strokeWidth={1.75} />}
            value={s.worktreePath}
            onChange={(e) => save.settings('worktreePath', { worktreePath: e.target.value })}
            spellCheck={false}
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup id="commits">
        <SettingRow id="coAuthor">
          <SettingSwitch
            rowId="coAuthor"
            checked={s.coAuthor}
            onCheckedChange={(coAuthor) => save.settings('coAuthor', { coAuthor })}
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup id="pullRequests">
        <SettingRow id="draftPrs">
          <SettingSwitch
            rowId="draftPrs"
            checked={s.draftPrs}
            onCheckedChange={(draftPrs) => save.settings('draftPrs', { draftPrs })}
          />
        </SettingRow>
      </SettingGroup>
    </>
  );
}
