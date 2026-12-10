import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Routine } from '@/domain';
import { Button, EmptyState } from '@/design-system/primitives';
import { Mascot } from '@/design-system/mascots';
import { useDraft } from '../store/draft-context';
import { RoutineCard } from './RoutineCard';
import { RoutineDialog } from './RoutineDialog';
import { SectionFrame } from './SectionFrame';

export function RoutinesSection() {
  const { t } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);
  const [editing, setEditing] = useState<Routine | 'new' | null>(null);

  const upsert = (routine: Routine) =>
    set(
      'routines',
      draft.routines.some((item) => item.id === routine.id)
        ? draft.routines.map((item) => (item.id === routine.id ? routine : item))
        : [...draft.routines, routine],
    );

  return (
    <SectionFrame
      section="routines"
      actions={
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus strokeWidth={1.75} />}
          onClick={() => setEditing('new')}
        >
          {t('routines.new')}
        </Button>
      }
    >
      {draft.routines.length === 0 ? (
        <EmptyState
          icon={<Mascot spec={draft.mascot} mood="sleeping" size="xl" />}
          title={t('routines.emptyTitle')}
          description={t('routines.emptyHint', { name: draft.name })}
          action={
            <Button variant="primary" onClick={() => setEditing('new')}>
              {t('routines.new')}
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {draft.routines.map((routine) => (
            <RoutineCard
              key={routine.id}
              routine={routine}
              onChange={upsert}
              onEdit={() => setEditing(routine)}
              onDelete={() =>
                set(
                  'routines',
                  draft.routines.filter((item) => item.id !== routine.id),
                )
              }
            />
          ))}
        </div>
      )}
      <RoutineDialog
        agentId={draft.id}
        tools={draft.tools}
        routine={editing === 'new' ? null : editing}
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        onSave={upsert}
      />
    </SectionFrame>
  );
}
