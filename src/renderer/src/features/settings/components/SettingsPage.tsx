import { Settings } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { Page, PageBody, PageHeader } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { useHotkey } from '@/shared/hooks/use-hotkey';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { SettingsSearchContext } from '../lib/search-context';
import {
  filterSettings,
  isSectionId,
  settingsIndex,
  settingsSections,
  type SettingsSectionId,
} from '../lib/settings-index';
import { useSettingsStore } from '../lib/settings-store';
import { applyOverrides, filterShortcuts } from '../lib/shortcuts';
import { useNarrow } from '../lib/use-narrow';
import { SettingsNav } from './SettingsNav';
import { SettingsRightPanel } from './SettingsRightPanel';
import { SettingsSearchResults } from './SettingsSearchResults';
import { SettingsSectionView } from './SettingsSectionView';

/** Below this page width the section nav shows icons only. */
const NARROW_WIDTH = 720;

export function SettingsPage() {
  const { t } = useTranslation('settings');
  usePageTab({ title: t('title'), icon: <Settings strokeWidth={1.75} /> });
  const navigate = useNavigate();
  const params = useParams();
  const active: SettingsSectionId = isSectionId(params['section']) ? params['section'] : 'general';
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [navOpen, setNavOpen] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(frameRef, NARROW_WIDTH);
  useHotkey('mod+f', () => {
    setNavOpen(true);
    requestAnimationFrame(() => searchRef.current?.focus());
  });

  const shortcuts = useResource(() => services.session.shortcuts(), []);
  const overrides = useSettingsStore((s) => s.shortcutOverrides);

  const counts = useMemo(() => {
    if (!query.trim()) return null;
    const matches = filterSettings(settingsIndex, query, (key) => t(key));
    const result: Partial<Record<SettingsSectionId, number>> = {};
    for (const entry of settingsIndex) {
      if (matches.has(entry.id)) result[entry.section] = (result[entry.section] ?? 0) + 1;
    }
    const keys = applyOverrides(shortcuts.data ?? [], overrides);
    const hits = filterShortcuts(keys, query, (s) =>
      t(`shortcutLabels.${s.id}`, { defaultValue: s.label }),
    );
    if (hits.length) result.shortcuts = hits.length;
    return { matches, perSection: result };
  }, [query, t, shortcuts.data, overrides]);

  const select = (section: SettingsSectionId) => {
    setQuery('');
    setNavOpen(false);
    void navigate(`/settings/${section}`);
  };

  return (
    <Page>
      <PageHeader title={t('title')} icon={<Settings strokeWidth={1.75} />} />
      <div ref={frameRef} className="flex min-h-0 flex-1">
        <SettingsNav
          active={active}
          onSelect={select}
          query={query}
          onQueryChange={setQuery}
          counts={counts?.perSection ?? null}
          searchRef={searchRef}
          compact={narrow && !navOpen && query === ''}
          onExpand={() => {
            setNavOpen(true);
            requestAnimationFrame(() => searchRef.current?.focus());
          }}
        />
        <PageBody className="max-w-[680px] pb-16">
          <SettingsSearchContext value={{ query, matches: counts?.matches ?? null }}>
            {counts ? (
              <SettingsSearchResults
                query={query}
                sections={settingsSections.filter((s) => (counts.perSection[s] ?? 0) > 0)}
                onClear={() => setQuery('')}
              />
            ) : (
              <SettingsSectionView section={active} />
            )}
          </SettingsSearchContext>
        </PageBody>
      </div>
      <RightPanelContent>
        <SettingsRightPanel section={active} />
      </RightPanelContent>
    </Page>
  );
}
