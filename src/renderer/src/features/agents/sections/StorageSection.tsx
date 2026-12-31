import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { useQuery, runCommand } from '@/services';
import { Retry } from '../common/Retry';
import { Button, Skeleton, toast } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';

import { useDraft } from '../store/draft-context';

import { OutputFolder } from '../storage/OutputFolder';
import { StorageLimit } from '../storage/StorageLimit';
import { StorageUsage } from '../storage/StorageUsage';
import { SectionFrame } from './SectionFrame';

export function StorageSection() {
  const { t } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);

  const [, setParams] = useSearchParams();
  const agentId = draft.coreId;
  const measured = useQuery('agents.storage', { id: agentId });
  const data = measured.data;
  const storage = {
    ...draft.storage,
    ...(data
      ? {
          usedBytes: data.usedBytes ?? 0,
          breakdown: data.breakdown,
          lastCleanedAt: data.lastCleanedAt,
        }
      : {}),
  };
  const onClearCache = () =>
    void runCommand('storage.clearCache', { agentId })
      .then(({ freedBytes }) => {
        toast({
          tone: 'success',
          title: t('storage.cacheCleared', { size: formatBytes(freedBytes) }),
        });
        void measured.refetch();
      })
      .catch(() => undefined);
  return (
    <SectionFrame
      section="storage"
      actions={
        <Button
          size="sm"
          onClick={() => void runCommand('storage.recount', { agentId }).catch(() => undefined)}
        >
          {t('indexing.recount')}
        </Button>
      }
    >
      {measured.status === 'loading' ? (
        <Skeleton lines={4} />
      ) : !data ? (
        <Retry retry={measured.refetch} />
      ) : data.usedBytes !== null ? (
        <StorageUsage
          storage={storage}
          agentName={draft.name}
          countedAt={data.recountedAt}
          onClearCache={onClearCache}
          onManageArtifacts={() => setParams({ section: 'artifacts' }, { replace: true })}
        />
      ) : null}
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t('storage.limitTitle')}</h3>
        <StorageLimit
          storage={storage}
          onLimitChange={(limitBytes) => set('storage', { ...storage, limitBytes })}
        />
      </div>
      <OutputFolder
        agentId={agentId}
        storage={storage}
        agentName={draft.name}
        onChange={(next) => set('storage', next)}
      />
    </SectionFrame>
  );
}
