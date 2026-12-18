import { CirclePlay } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Mascot } from '@/design-system/mascots';
import { EmptyState, PageBody } from '@/design-system/primitives';
import { usePipelines } from '@/services/code';
import { MoreRows, CodeQueryState } from '../shared/CodeQueryState';
import { DispatchWorkflow } from './DispatchWorkflow';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { useRepo } from '../hooks/use-repo';
import { CodeFrame } from '../shared/CodeFrame';
import { ListSkeleton } from '../shared/ListSkeleton';
import { RepoPanel } from '../shared/RepoPanel';
import { PipelineRow } from './PipelineRow';

/** `/code/:repoId/pipelines` — recent CI runs. */
export function PipelinesPage() {
  const { repoId = '' } = useParams();
  const { t } = useTranslation('code');
  usePageTab({ title: t('tabs.pipelines'), icon: <CirclePlay strokeWidth={1.75} /> });
  const { repo } = useRepo(repoId);
  const pipelines = usePipelines(repoId);
  return (
    <CodeFrame
      repoId={repoId}
      tab="pipelines"
      actions={repo && repo.host !== 'local' ? <DispatchWorkflow repo={repo} key={repoId} /> : null}
    >
      <div className="grid h-8 shrink-0 grid-cols-[1rem_minmax(0,1fr)_minmax(0,12rem)_7rem_5rem_3rem] items-center gap-x-4 border-b border-line px-6 text-2xs font-medium text-fg-muted">
        <span />
        <span>{t('pipelines.col.run')}</span>
        <span>{t('pipelines.col.branch')}</span>
        <span>{t('pipelines.col.trigger')}</span>
        <span className="text-right">{t('pipelines.col.duration')}</span>
        <span className="text-right">{t('pipelines.col.started')}</span>
      </div>
      <PageBody padded={false}>
        {pipelines.status !== 'ready' ? (
          pipelines.status === 'loading' ? (
            <ListSkeleton />
          ) : (
            <CodeQueryState query={pipelines} />
          )
        ) : pipelines.items.length === 0 ? (
          <EmptyState
            icon={
              <Mascot
                spec={{ seed: 'no-ci', shape: 'square', hue: 'iris', accessory: 'none' }}
                mood="sleeping"
                size="xl"
              />
            }
            title={t('pipelines.empty')}
            description={t('pipelines.emptyHint')}
          />
        ) : (
          pipelines.items.map((pipeline) => <PipelineRow key={pipeline.id} pipeline={pipeline} />)
        )}
        {pipelines.status === 'ready' && <MoreRows query={pipelines} />}
      </PageBody>
      {repo ? (
        <RightPanelContent>
          <RepoPanel repo={repo} />
        </RightPanelContent>
      ) : null}
    </CodeFrame>
  );
}
