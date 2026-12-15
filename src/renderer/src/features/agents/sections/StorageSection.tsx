import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { toast } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import { clearCache } from '../lib/storage';
import { useDraft } from '../store/draft-context';
import { useApplyNow } from '../store/use-apply-now';
import { OutputFolder } from '../storage/OutputFolder';
import { StorageLimit } from '../storage/StorageLimit';
import { StorageUsage } from '../storage/StorageUsage';
import { SectionFrame } from './SectionFrame';

export function StorageSection() {
  const { t } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);
  const apply = useApplyNow();
  const [, setParams] = useSearchParams();
  const { storage } = draft;

  const onClearCache = () => {
    const freed = storage.breakdown.cache;
    apply((agent) => ({ ...agent, storage: clearCache(agent.storage, new Date().toISOString()) }));
    toast({ tone: 'success', title: t('storage.cacheCleared', { size: formatBytes(freed) }) });
  };

  return (
    <SectionFrame section="storage">
      {/* Usage is unknown until the Core measures it (L02, M4): no made-up figure. */}
      {draft.usageKnown ? (
        <StorageUsage
          storage={storage}
          agentName={draft.name}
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
        storage={storage}
        agentName={draft.name}
        onChange={(next) => set('storage', next)}
      />
    </SectionFrame>
  );
}
