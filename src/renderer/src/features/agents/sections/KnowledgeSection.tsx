import { useTranslation } from 'react-i18next';
import { EmptyState, Meter } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import { useDraft } from '../store/draft-context';
import { KnowledgeBlock } from '../common/KnowledgeBlock';
import { SectionFrame } from './SectionFrame';

const QUOTA = 1024 ** 3;

export function KnowledgeSection() {
  const { t } = useTranslation('agents');
  const items = useDraft((state) => state.draft.knowledge);
  const set = useDraft((state) => state.set);
  const used = items.reduce((sum, item) => sum + (item.sizeBytes ?? 0), 0);

  return (
    <SectionFrame section="knowledge">
      <KnowledgeBlock
        items={items}
        showMoreSources
        onChange={(next) => set('knowledge', next)}
        onRetry={(item) =>
          set(
            'knowledge',
            items.map((other) =>
              other.id === item.id ? { ...other, status: 'indexing', progress: 0.05 } : other,
            ),
          )
        }
        empty={
          <EmptyState
            size="sm"
            className="rounded-lg border border-dashed border-line"
            title={t('knowledge.emptyTitle')}
            description={t('knowledge.emptyHint')}
          />
        }
      />

      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between text-xs text-fg-muted tabular">
          <span>{t('knowledge.storage')}</span>
          <span>
            {t('knowledge.storageOf', { used: formatBytes(used), total: formatBytes(QUOTA) })}
          </span>
        </div>
        <Meter value={used / QUOTA} aria-label={t('knowledge.storage')} />
      </div>
    </SectionFrame>
  );
}
