import { MessageSquare, Plus, SearchX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button, EmptyState } from '@/design-system/primitives';
import { Mascot } from '@/design-system/mascots';
import type { Agent } from '@/domain';

export interface TasksEmptyProps {
  /** `none`: the workspace has no tasks; `filtered`: filters hide everything. */
  kind: 'none' | 'filtered';
  lead?: Agent;
  onCreate: () => void;
  onClearFilters: () => void;
}

/** Designed empty states for the board and the list. */
export function TasksEmpty({ kind, lead, onCreate, onClearFilters }: TasksEmptyProps) {
  const { t } = useTranslation('tasks');
  const navigate = useNavigate();

  if (kind === 'filtered') {
    return (
      <EmptyState
        className="h-full"
        icon={
          lead ? (
            <Mascot spec={lead.mascot} mood="thinking" size="xl" />
          ) : (
            <SearchX strokeWidth={1.75} />
          )
        }
        title={t('empty.filteredTitle')}
        description={t('empty.filteredHint')}
        action={
          <Button variant="secondary" onClick={onClearFilters}>
            {t('filters.clearAll')}
          </Button>
        }
      />
    );
  }

  return (
    <EmptyState
      className="h-full"
      icon={lead ? <Mascot spec={lead.mascot} mood="idle" size="xl" /> : undefined}
      title={t('empty.title')}
      description={t('empty.hint')}
      action={
        <div className="flex gap-2">
          <Button variant="primary" icon={<Plus strokeWidth={1.75} />} onClick={onCreate}>
            {t('empty.create')}
          </Button>
          <Button
            variant="secondary"
            icon={<MessageSquare strokeWidth={1.75} />}
            onClick={() => navigate('/chat/dm-nova')}
          >
            {t('empty.askNova')}
          </Button>
        </div>
      }
    />
  );
}
