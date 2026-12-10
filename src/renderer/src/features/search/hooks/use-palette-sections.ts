import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  buildIndex,
  mergeCommands,
  needsYouItems,
  recentItems,
  type SearchData,
} from '../lib/build-index';
import { builtInCommands, SUGGESTED_COMMAND_IDS } from '../lib/built-in-commands';
import type { MatchRange } from '../lib/fuzzy';
import { searchItems, type SearchItem } from '../lib/results';
import type { Scope } from '../lib/scope';
import { useSearchStore } from '../store';

export interface PaletteRow {
  value: string;
  item: SearchItem;
  ranges: MatchRange[];
}

export interface PaletteSection {
  id: string;
  label: string;
  tone?: 'default' | 'warning';
  /** Scope that Tab / "Show all" switches to. */
  scope?: Scope;
  rows: PaletteRow[];
  /** Total matches when the group was cut at the limit. */
  more?: number;
}

const RECENTS_SHOWN = 6;

/** Turns data + query + scope into the sections the palette renders. */
export function usePaletteSections(
  data: SearchData | undefined,
  query: string,
  scope: Scope | null,
): PaletteSection[] {
  const { t, i18n } = useTranslation('search');
  const registered = useSearchStore((state) => state.commands);
  const recents = useSearchStore((state) => state.recents);
  const language = i18n.language;

  const commands = useMemo(
    () => mergeCommands(registered, builtInCommands, t),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- titles change with the language
    [registered, t, language],
  );
  const index = useMemo(
    () => (data ? buildIndex(data, commands, t) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- titles change with the language
    [data, commands, t, language],
  );

  return useMemo(() => {
    if (!data) return [];
    const trimmed = query.trim();
    if (!trimmed && !scope) {
      const toRows = (prefix: string, items: SearchItem[]) =>
        items.map((item) => ({ value: `${prefix}:${item.id}`, item, ranges: [] }));
      // A registered twin may have replaced the built-in; fall back to matching its title.
      const suggested = SUGGESTED_COMMAND_IDS.flatMap((id) => {
        const builtIn = builtInCommands.find((command) => command.id === id);
        const title = builtIn ? t(builtIn.titleKey) : undefined;
        return (
          index.find((item) => item.id === `command:${id}`) ??
          index.find((item) => item.group === 'commands' && item.title === title) ??
          []
        );
      });
      const sections: PaletteSection[] = [
        {
          id: 'needs-you',
          label: t('groups.needsYou'),
          tone: 'warning',
          rows: toRows('needs', needsYouItems(data, t)),
        },
        {
          id: 'recent',
          label: t('groups.recent'),
          rows: toRows('recent', recentItems(recents, index, data, RECENTS_SHOWN)),
        },
        {
          id: 'suggested',
          label: t('groups.suggested'),
          scope: 'commands',
          rows: toRows('suggest', suggested),
        },
      ];
      return sections.filter((section) => section.rows.length);
    }
    return searchItems(index, trimmed, { scope }).map((group) => ({
      id: group.id,
      label: t(`groups.${group.id}`),
      scope: scope ? undefined : group.id,
      rows: group.items.map((entry) => ({
        value: entry.item.id,
        item: entry.item,
        ranges: entry.ranges,
      })),
      more: group.total > group.items.length ? group.total : undefined,
    }));
  }, [data, index, query, scope, recents, t]);
}
