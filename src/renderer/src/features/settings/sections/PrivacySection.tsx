import { Download, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Checkbox } from '@/design-system/primitives';
import { useCommand, useDataLayer, useQuery } from '@/services';
import { formatBytes } from '@/shared/lib/format';
import { OnComputer } from '../components/OnComputer';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SecurityLogGroup } from '../security-log/SecurityLog';
import { VaultGroup } from '../vault/VaultGroup';
import { AgentMemoryClear } from './AgentMemoryClear';
import { DeleteAllData } from './DeleteAllData';
import { StorageMaintenance } from './StorageMaintenance';
import { StorageRepair } from './StorageRepair';
import { BackupSettings, useStorageJob } from './BackupSettings';
import { Diagnostics } from './privacy/Diagnostics';
import { RemoveKoda } from './privacy/RemoveKoda';

function ImageHosts() {
  const { t } = useTranslation('settings');
  const hosts = useQuery('media.listHosts', {});
  const remove = useCommand('media.removeHost');
  const local = useDataLayer().target !== 'pwa';
  const rows = hosts.data?.items ?? [];
  return (
    <SettingGroup id="imageHosts">
      <SettingRow
        id="remoteImages"
        below={
          rows.length === 0 ? (
            <span className="text-xs text-fg-muted">
              {hosts.status === 'ready' ? t('privacyData.empty') : t('privacyData.unknown')}
            </span>
          ) : (
            <ul className="flex flex-col gap-2">
              {rows.map(({ host, pathPrefix, source }) => (
                <li key={host} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 font-mono text-xs break-all text-fg-secondary">
                    {host}
                    {pathPrefix}
                  </span>
                  <span className="text-xs text-fg-muted">
                    {source === 'default'
                      ? t('privacyData.defaultHost')
                      : t('privacyData.hostWide')}
                  </span>
                  {local ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('actions.removeHost', { host })}
                      disabled={remove.state === 'pending'}
                      onClick={() => void remove.run({ host })}
                    >
                      {t('privacyData.remove')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        }
      />
    </SettingGroup>
  );
}

export function PrivacySection() {
  const { t } = useTranslation('settings');
  const stats = useQuery('app.storageStats', {});
  const [includeWorkspaceFiles, setFiles] = useState(false);
  const exportData = useCommand('storage.export');
  const job = useStorageJob(t('toasts.exported'));
  const local = useDataLayer().target !== 'pwa';
  const startExport = async () => {
    const result = await exportData.run({ destination: { pick: true }, includeWorkspaceFiles });
    if (result) await job.follow(result.jobId);
  };
  return (
    <>
      <Diagnostics />
      <SettingGroup id="storage">
        <SettingRow
          id="dataFolder"
          below={
            <div className="flex min-h-control-md items-center gap-2 rounded-md border border-line bg-inset px-2.5 text-xs">
              <FolderOpen strokeWidth={1.75} className="size-3.5 text-fg-muted" />
              <span className="min-w-0 flex-1 font-mono break-all text-fg-secondary">
                {stats.data?.dataDir ?? t('privacyData.unknown')}
              </span>
              {stats.data && (
                <span className="text-fg-muted tabular">{formatBytes(stats.data.totalBytes)}</span>
              )}
            </div>
          }
        />
        <SettingRow
          id="exportData"
          below={
            <>
              <p className="text-xs text-fg-secondary">{t('privacy.export_warning')}</p>
              {local ? (
                <Checkbox
                  checked={includeWorkspaceFiles}
                  onCheckedChange={(v) => setFiles(v === true)}
                  label={t('privacyData.includingFiles')}
                />
              ) : null}
            </>
          }
        >
          <OnComputer>
            <Button
              size="md"
              variant="secondary"
              loading={exportData.state === 'pending' || job.busy}
              icon={<Download strokeWidth={1.75} className="size-4" />}
              onClick={() => void startExport()}
            >
              {t('common:actions.export')}
            </Button>
          </OnComputer>
        </SettingRow>
      </SettingGroup>
      <VaultGroup />
      <ImageHosts />
      <SecurityLogGroup />
      <BackupSettings onChange={stats.refetch} />
      <SettingGroup advanced id="maintenance">
        <StorageMaintenance refresh={stats.refetch} />
        <StorageRepair />
      </SettingGroup>
      <SettingGroup id="danger" tone="danger">
        <SettingRow id="clearMemory">
          <OnComputer>
            <AgentMemoryClear />
          </OnComputer>
        </SettingRow>
        <SettingRow id="deleteAll">
          <OnComputer>
            <DeleteAllData />
          </OnComputer>
        </SettingRow>
        <RemoveKoda />
      </SettingGroup>
    </>
  );
}
