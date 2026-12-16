import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { useQuery } from '@/services';
import { EmptyState, Checkbox, Skeleton } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import { useDraft } from '../store/draft-context';
import { KnowledgeBlock } from '../common/KnowledgeBlock';
import { KnowledgeCitation } from '../common/KnowledgeCitation';
import { Retry } from '../common/Retry';
import { SectionFrame } from './SectionFrame';

export function KnowledgeSection() {
  const { t } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);
  const agentId = draft.coreId;
  const items = useQuery('knowledge.list', { agentId });
  const storage = useQuery('agents.storage', { id: agentId });
  const [params] = useSearchParams();
  const item = params.get('item'),
    chunk = params.get('chunk');
  return (
    <SectionFrame section="knowledge">
      <Checkbox
        label={t('indexing.auto')}
        checked={draft.knowledgeAutoInject ?? false}
        onCheckedChange={(v) => set('knowledgeAutoInject', v === true)}
      />
      {item && chunk && /^\d+$/.test(chunk) && (
        <KnowledgeCitation
          key={item + ':' + chunk}
          itemId={item}
          chunk={Number(chunk)}
          label={t('indexing.show')}
          initialOpen
        />
      )}
      {items.data ? (
        <KnowledgeBlock
          agentId={agentId}
          items={items.data}
          showMoreSources
          empty={
            <EmptyState
              size="sm"
              className="rounded-lg border border-dashed border-line"
              title={t('knowledge.emptyTitle')}
              description={t('knowledge.emptyHint')}
            />
          }
        />
      ) : items.status === 'loading' ? (
        <Skeleton lines={5} />
      ) : (
        <Retry retry={items.refetch} />
      )}
      {storage.data && storage.data.usedBytes !== null && (
        <p className="text-xs text-fg-muted">
          {t('knowledge.storage')} · {formatBytes(storage.data.breakdown.knowledge)}
        </p>
      )}
    </SectionFrame>
  );
}
