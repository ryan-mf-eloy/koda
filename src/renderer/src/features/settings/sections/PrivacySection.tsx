import { Check, Download, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ConfirmDialog, toast } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import { usePreferences } from '@/shared/preferences';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SettingSwitch } from '../components/SettingSwitch';
import { useSettingsStore } from '../lib/settings-store';
import { useSave } from '../lib/use-save';
import { useTimeouts } from '@/shared/hooks/use-timeouts';

const COLLECTED = ['crashes', 'performance', 'features'] as const;
const STORAGE_BYTES = 486 * 1024 * 1024;

export function PrivacySection() {
  const { t } = useTranslation('settings');
  const save = useSave();
  const telemetry = usePreferences((s) => s.telemetry);
  const storeLocally = useSettingsStore((s) => s.storeLocally);
  const [confirm, setConfirm] = useState<'memory' | 'delete'>('memory');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const ask = (kind: 'memory' | 'delete') => {
    setConfirm(kind);
    setConfirmOpen(true);
  };
  const [exporting, setExporting] = useState(false);

  const { later } = useTimeouts();
  const exportData = () => {
    setExporting(true);
    later(() => {
      setExporting(false);
      toast({
        title: t('toasts.exported'),
        description: '~/Downloads/koda-export.zip',
        tone: 'success',
      });
    }, 1200);
  };

  return (
    <>
      <SettingGroup id="telemetry">
        <SettingRow
          id="telemetry"
          below={
            <ul className="flex flex-col gap-1 rounded-md bg-inset px-3 py-2.5 text-xs text-fg-muted">
              {COLLECTED.map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <Check strokeWidth={2} className="size-3 text-fg-faint" />
                  {t(`options.collected.${item}`)}
                </li>
              ))}
              <li className="mt-1 text-fg-secondary">{t('options.collected.never')}</li>
            </ul>
          }
        >
          <SettingSwitch
            rowId="telemetry"
            checked={telemetry}
            onCheckedChange={(value) => save.preferences('telemetry', { telemetry: value })}
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup id="storage">
        <SettingRow
          id="storeLocally"
          below={
            <div className="flex h-control-md items-center gap-2 rounded-md border border-line bg-inset px-2.5 text-xs">
              <FolderOpen strokeWidth={1.75} className="size-3.5 text-fg-muted" />
              <span className="min-w-0 flex-1 truncate font-mono text-fg-secondary">
                ~/Library/Application Support/Koda/conversations
              </span>
              <span className="text-fg-muted tabular">{formatBytes(STORAGE_BYTES)}</span>
            </div>
          }
        >
          <SettingSwitch
            rowId="storeLocally"
            checked={storeLocally}
            onCheckedChange={(value) => save.settings('storeLocally', { storeLocally: value })}
          />
        </SettingRow>
        <SettingRow id="exportData">
          <Button
            size="md"
            variant="secondary"
            loading={exporting}
            icon={<Download strokeWidth={1.75} className="size-4" />}
            onClick={exportData}
          >
            {t('common:actions.export')}
          </Button>
        </SettingRow>
      </SettingGroup>

      <SettingGroup id="danger" tone="danger">
        <SettingRow id="clearMemory">
          <Button size="md" variant="danger" onClick={() => ask('memory')}>
            {t('actions.clearMemory')}
          </Button>
        </SettingRow>
        <SettingRow id="deleteAll">
          <Button size="md" variant="danger" onClick={() => ask('delete')}>
            {t('actions.deleteAll')}
          </Button>
        </SettingRow>
      </SettingGroup>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={confirm === 'delete' ? t('confirm.deleteTitle') : t('confirm.memoryTitle')}
        description={
          confirm === 'delete' ? t('confirm.deleteDescription') : t('confirm.memoryDescription')
        }
        confirmLabel={confirm === 'delete' ? t('actions.deleteAll') : t('actions.clearMemory')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => {
          toast({
            title: confirm === 'delete' ? t('toasts.deleted') : t('toasts.memoryCleared'),
            tone: 'success',
          });
        }}
      />
    </>
  );
}
