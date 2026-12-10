import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ConfirmDialog, Kbd, toast } from '@/design-system/primitives';
import { usePreferences } from '@/shared/preferences';
import type { SettingsSectionId } from '../lib/settings-index';
import { useSettingsStore } from '../lib/settings-store';
import { sectionIcons } from './section-icons';

export interface SettingsRightPanelProps {
  section: SettingsSectionId;
}

/** Side notes: what the current section is about, and a way back to defaults. */
export function SettingsRightPanel({ section }: SettingsRightPanelProps) {
  const { t } = useTranslation('settings');
  const [confirm, setConfirm] = useState(false);
  const Icon = sectionIcons[section];

  return (
    <div className="flex flex-col gap-5 p-3">
      <section className="flex flex-col gap-2">
        <span className="flex size-8 items-center justify-center rounded-md bg-hover text-fg-secondary">
          <Icon strokeWidth={1.75} className="size-4" />
        </span>
        <h2 className="text-sm font-medium text-fg">{t(`sections.${section}`)}</h2>
        <p className="text-xs text-fg-muted">{t(`sectionDescriptions.${section}`)}</p>
      </section>
      <section className="flex flex-col gap-1.5 text-xs text-fg-muted">
        <p>{t('panel.autosave')}</p>
        <p className="flex items-center gap-1.5">
          {t('panel.searchTip')} <Kbd keys={['mod', 'F']} />
        </p>
      </section>
      <Button
        size="sm"
        variant="outline"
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
