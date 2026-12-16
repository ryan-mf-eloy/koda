import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MemoryEntry } from '@/domain';
import { Button, EmptyState, SearchInput, Switch, Tabs } from '@/design-system/primitives';
import { Mascot } from '@/design-system/mascots';
import { knownMemoryCount } from '../lib/counts';
import { countByKind, filterMemory, memoryKinds, type MemoryFilter } from '../lib/memory';
import { useDraft } from '../store/draft-context';
import { MemoryDialog } from './MemoryDialog';
import { MemoryRow } from './MemoryRow';
import { SectionFrame } from './SectionFrame';

export function MemorySection() {
  const { t } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);
  const [filter, setFilter] = useState<MemoryFilter>({ query: '', kind: 'all' });
  const [editing, setEditing] = useState<MemoryEntry | 'new' | null>(null);
  const entries = filterMemory(draft.memory, filter);
  const counts = countByKind(draft.memory);

  const upsert = (entry: MemoryEntry) =>
    set(
      'memory',
      draft.memory.some((item) => item.id === entry.id)
        ? draft.memory.map((item) => (item.id === entry.id ? entry : item))
        : [entry, ...draft.memory],
    );

  return (
    <SectionFrame
      section="memory"
      actions={
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus strokeWidth={1.75} />}
          disabled={!draft.memoryEnabled}
          onClick={() => setEditing('new')}
        >
          {t('memory.add')}
        </Button>
      }
    >
      <div className="flex items-center gap-4 rounded-lg border border-line bg-surface px-3 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm">{t('memory.enabled')}</span>
          <span className="text-xs text-fg-muted">
            {t('memory.enabledHint', { name: draft.name })}
          </span>
        </div>
        <Switch
          checked={draft.memoryEnabled}
          onCheckedChange={(value) => set('memoryEnabled', value)}
          aria-label={t('memory.enabled')}
        />
      </div>

      {!draft.memoryEnabled ? (
        <EmptyState
          icon={<Mascot spec={draft.mascot} mood="sleeping" size="xl" />}
          title={t('memory.disabledTitle')}
          description={t('memory.disabledHint', { name: draft.name })}
          action={
            <Button variant="secondary" onClick={() => set('memoryEnabled', true)}>
              {t('memory.turnOn')}
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput
              containerClassName="w-56"
              value={filter.query}
              onValueChange={(query) => setFilter((current) => ({ ...current, query }))}
              placeholder={t('memory.search')}
            />
            <Tabs
              variant="pill"
              size="sm"
              label={t('memory.kindFilter')}
              value={filter.kind}
              onValueChange={(kind) =>
                setFilter((current) => ({ ...current, kind: kind as MemoryFilter['kind'] }))
              }
              items={(['all', ...memoryKinds] as const).map((kind) => ({
                value: kind,
                label: t(`memory.kinds.${kind}`),
                ...(knownMemoryCount(draft.memory) === null ? {} : { count: counts[kind] }),
              }))}
            />
          </div>
          {draft.memory.length === 0 ? (
            <EmptyState
              icon={<Mascot spec={draft.mascot} mood="idle" size="xl" />}
              title={t('memory.emptyTitle')}
              description={t('memory.emptyHint', { name: draft.name })}
              action={
                <Button variant="primary" onClick={() => setEditing('new')}>
                  {t('memory.add')}
                </Button>
              }
            />
          ) : entries.length === 0 ? (
            <EmptyState
              size="sm"
              title={t('memory.noMatch')}
              description={t('memory.noMatchHint')}
            />
          ) : (
            <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
              {entries.map((entry) => (
                <MemoryRow
                  key={entry.id}
                  entry={entry}
                  onTogglePin={() => upsert({ ...entry, pinned: !entry.pinned })}
                  onEdit={() => setEditing(entry)}
                  onDelete={() =>
                    set(
                      'memory',
                      draft.memory.filter((item) => item.id !== entry.id),
                    )
                  }
                />
              ))}
            </ul>
          )}
        </div>
      )}
      <MemoryDialog
        entry={editing === 'new' ? null : editing}
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        onSave={upsert}
      />
    </SectionFrame>
  );
}
