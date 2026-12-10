import { useMemo } from 'react';
import type { Preferences } from '@/domain';
import { usePreferences } from '@/shared/preferences';
import { useSettingsStore, type SettingsValues } from './settings-store';

/** Apply a change and flash the row's "Saved" tick. */
export function useSave() {
  const update = useSettingsStore((s) => s.update);
  const markSaved = useSettingsStore((s) => s.markSaved);
  const setPreferences = usePreferences((s) => s.set);
  return useMemo(
    () => ({
      settings: (rowId: string, patch: Partial<SettingsValues>) => update(rowId, patch),
      preferences: (rowId: string, patch: Partial<Preferences>) => {
        setPreferences(patch);
        markSaved(rowId);
      },
      saved: markSaved,
    }),
    [update, markSaved, setPreferences],
  );
}
