import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ConfirmDialog, Kbd, toast } from '@/design-system/primitives';
import { usePreferences } from '@/shared/preferences';
import { useSettingsStore } from '../lib/settings-store';

/**
 * Side notes: how settings save, the search shortcut, and a way back to defaults. The section's
 * title and description are already the page heading, so they are not repeated here.
 */
export function SettingsRightPanel() {
  const { t } = useTranslation('settings');
  const [confirm, setConfirm] = useState(false);

  return (
    <div className="flex flex-col gap-5 p-3">
      <section className="flex flex-col gap-1.5 text-xs text-fg-muted">
        <p>{t('panel.autosave')}</p>
        <p className="flex items-center gap-1.5">
          {t('panel.searchTip')} <Kbd keys={['mod', 'F']} />
        </p>
      </section>
      <Button
        size="sm"
        variant="ghost"
        className="self-start"
        icon={<RotateCcw strokeWidth={1.75} className="size-4" />}
        onClick={() => setConfirm(true)}
      >
        {t('panel.reset')}
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('panel.resetTitle')}
        description={t('panel.resetDescription')}
        confirmLabel={t('panel.reset')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => {
          useSettingsStore.getState().reset();
          usePreferences.getState().reset();
          toast({ title: t('toasts.reset'), tone: 'success' });
        }}
      />
    </div>
  );
}
