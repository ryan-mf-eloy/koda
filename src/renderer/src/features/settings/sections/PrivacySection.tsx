import { Download, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Checkbox, Dialog, Input } from '@/design-system/primitives';
import { useCommand, useQuery } from '@/services';
import { formatBytes } from '@/shared/lib/format';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { useSettingsStore } from '../lib/settings-store';
import { AgentMemoryClear } from './AgentMemoryClear';
import { StorageMaintenance } from './StorageMaintenance';
import { BackupSettings, useStorageJob } from './BackupSettings';

function ImageHosts() {
  const { t } = useTranslation('settings');
  const hosts = useQuery('media.listHosts', {});
  const remove = useCommand('media.removeHost');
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
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('actions.removeHost', { host })}
                    disabled={remove.state === 'pending'}
                    onClick={() => void remove.run({ host })}
                  >
                    {t('privacyData.remove')}
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      />
    </SettingGroup>
  );
}

function DeleteAllData() {
  const { t } = useTranslation('settings');
  const wipe = useCommand('storage.wipe');
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [files, setFiles] = useState(false);
  const workspace = useSettingsStore((s) => s.workspaceFolder);
  const word = t('privacyData.word');
  const busy = wipe.state === 'pending';
  const close = () => {
    if (busy) return;
    setOpen(false);
    setTyped('');
    setFiles(false);
  };
  const submit = async () => {
    if (typed !== word || busy) return;
    const result = await wipe.run({ confirm: 'delete-all', alsoWorkspaceFiles: files });
    if (result) close();
  };
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        {t('actions.deleteAll')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) close();
        }}
        title={t('confirm.deleteTitle')}
        description={t('confirm.deleteDescription')}
        footer={
          <>
            <Button variant="ghost" onClick={close} disabled={busy}>
              {t('common:actions.cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => void submit()}
              loading={busy}
              disabled={typed !== word}
            >
              {t('actions.deleteAll')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Checkbox
            label={t('privacyData.deleteFiles', {
              folder: workspace || t('privacyData.workspace'),
            })}
            checked={files}
            disabled={busy}
            onCheckedChange={(value) => setFiles(value === true)}
          />
          <label className="flex flex-col gap-1 text-sm text-fg-secondary">
            {t('privacyData.typeToDelete', { word })}
            <Input
              autoComplete="off"
              spellCheck={false}
              value={typed}
              disabled={busy}
              onChange={(event) => setTyped(event.target.value)}
            />
          </label>
        </div>
      </Dialog>
    </>
  );
}

export function PrivacySection() {
  const { t } = useTranslation('settings');
  const stats = useQuery('app.storageStats', {});
  const [includeWorkspaceFiles, setFiles] = useState(false);
  const exportData = useCommand('storage.export');
  const job = useStorageJob(t('toasts.exported'));
  const startExport = async () => {
    const result = await exportData.run({ destination: { pick: true }, includeWorkspaceFiles });
    if (result) await job.follow(result.jobId);
  };
  const upcoming = <span className="text-xs text-fg-muted">{t('privacyData.comingSoon')}</span>;
  return (
    <>
      <SettingGroup id="telemetry">
        <SettingRow id="telemetry">{upcoming}</SettingRow>
      </SettingGroup>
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
              <Checkbox
                checked={includeWorkspaceFiles}
                onCheckedChange={(v) => setFiles(v === true)}
                label={t('privacyData.includingFiles')}
              />
            </>
          }
        >
          <Button
            size="md"
            variant="secondary"
            loading={exportData.state === 'pending' || job.busy}
            icon={<Download strokeWidth={1.75} className="size-4" />}
            onClick={() => void startExport()}
          >
            {t('common:actions.export')}
          </Button>
        </SettingRow>
        <StorageMaintenance refresh={stats.refetch} />
      </SettingGroup>
      <ImageHosts />
      <BackupSettings onChange={stats.refetch} />
      <SettingGroup id="danger" tone="danger">
        <SettingRow id="clearMemory">
          <AgentMemoryClear />
        </SettingRow>
        <SettingRow id="deleteAll">
          <DeleteAllData />
        </SettingRow>
      </SettingGroup>
    </>
  );
}
