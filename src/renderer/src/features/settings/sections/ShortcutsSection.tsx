import { RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Shortcut } from '@/domain';
import { Button, ConfirmDialog, SearchInput, toast } from '@/design-system/primitives';
import { MascotLoader } from '@/design-system/mascots';
import { services, useResource } from '@/services';
import { useSettingsSearch } from '../lib/search-context';
import { useSettingsStore } from '../lib/settings-store';
import { applyOverrides, filterShortcuts } from '../lib/shortcuts';
import { ShortcutRow } from '../shortcuts/ShortcutRow';

const GROUPS: Shortcut['group'][] = ['general', 'navigation', 'chat', 'code'];

/** Searchable, rebindable keyboard shortcuts grouped like the app. */
export function ShortcutsSection() {
  const { t } = useTranslation('settings');
  const search = useSettingsSearch();
  const defaults = useResource(() => services.session.shortcuts(), []);
  const overrides = useSettingsStore((s) => s.shortcutOverrides);
  const update = useSettingsStore((s) => s.update);
  const [localQuery, setLocalQuery] = useState('');
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const searching = search.matches !== null;
  const query = searching ? search.query : localQuery;

  const all = useMemo(
    () => applyOverrides(defaults.data ?? [], overrides),
    [defaults.data, overrides],
  );
  const label = (s: Shortcut) => t(`shortcutLabels.${s.id}`, { defaultValue: s.label });
  const visible = filterShortcuts(all, query, label);

  if (defaults.status !== 'ready') return <MascotLoader variant="inline" className="py-6" />;

  const assign = (id: string, keys: string[], unbind?: string) => {
    const next = { ...overrides, [id]: keys };
    if (unbind) next[unbind] = [];
    update('shortcuts', { shortcutOverrides: next });
  };

  const resetOne = (id: string) => {
    const next = { ...overrides };
    delete next[id];
    update('shortcuts', { shortcutOverrides: next });
  };

  return (
    <div className="flex flex-col gap-5">
      {searching ? null : (
        <div className="flex items-center gap-2">
          <SearchInput
            value={localQuery}
            onValueChange={setLocalQuery}
            placeholder={t('shortcuts.search')}
            aria-label={t('shortcuts.search')}
            clearLabel={t('common:actions.clear')}
            containerClassName="flex-1"
          />
          <Button
            variant="ghost"
            icon={<RotateCcw strokeWidth={1.75} className="size-4" />}
            disabled={Object.keys(overrides).length === 0}
            onClick={() => setConfirmReset(true)}
          >
            {t('shortcuts.resetAll')}
          </Button>
        </div>
      )}
      {visible.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-muted">{t('shortcuts.empty')}</p>
      ) : null}
      {GROUPS.map((group) => {
        const rows = visible.filter((s) => s.group === group);
        if (rows.length === 0) return null;
        return (
          <section key={group} className="flex flex-col gap-2">
            <h3 className="px-1 text-xs font-medium text-fg-muted">
              {t(`shortcutGroups.${group}`)}
            </h3>
            <div className="flex flex-col rounded-lg border border-line bg-surface px-4 [&>*+*]:border-t [&>*+*]:border-line">
              {rows.map((shortcut) => (
                <ShortcutRow
                  key={shortcut.id}
                  shortcut={shortcut}
                  label={label(shortcut)}
                  query={query}
                  all={all}
                  recording={recordingId === shortcut.id}
                  overridden={overrides[shortcut.id] !== undefined}
                  onRecord={(on) => setRecordingId(on ? shortcut.id : null)}
                  onAssign={(keys, unbind) => assign(shortcut.id, keys, unbind)}
                  onReset={() => resetOne(shortcut.id)}
                  conflictLabel={label}
                />
              ))}
            </div>
          </section>
        );
      })}
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title={t('shortcuts.resetTitle')}
        description={t('shortcuts.resetDescription')}
        confirmLabel={t('shortcuts.resetAll')}
        cancelLabel={t('common:actions.cancel')}
        tone="neutral"
        onConfirm={() => {
          update('shortcuts', { shortcutOverrides: {} });
          toast({ title: t('toasts.shortcutsReset'), tone: 'success' });
        }}
      />
    </div>
  );
}
