import { CirclePlay } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Mascot } from '@/design-system/mascots';
import { EmptyState } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { useRepo } from '../hooks/use-repo';
import { applyJobStatuses } from '../lib/pipeline';
import { useReviewStore } from '../store/review-store';
import { ListSkeleton } from '../shared/ListSkeleton';
import { CodeFrame } from '../shared/CodeFrame';
import { RepoPanel } from '../shared/RepoPanel';
import { PipelineDetail } from './PipelineDetail';

/** `/code/:repoId/pipelines/:pipelineId` */
export function PipelineDetailPage() {
  const { repoId = '', pipelineId = '' } = useParams();
  const { t } = useTranslation('code');
  const { repo } = useRepo(repoId);
  const pipeline = useResource(
    () => services.code.pipeline(repoId, pipelineId),
    [repoId, pipelineId],
  );
  const statuses = useReviewStore((s) => s.statuses);
  usePageTab({
    title: pipeline.data
      ? `${pipeline.data.name} · ${pipeline.data.commitSha}`
      : t('tabs.pipelines'),
    icon: <CirclePlay strokeWidth={1.75} />,
  });

  return (
    <CodeFrame repoId={repoId} tab="pipelines">
      {pipeline.status !== 'ready' ? (
        <ListSkeleton />
      ) : pipeline.data ? (
        <PipelineDetail
          key={pipeline.data.id}
          pipeline={applyJobStatuses(pipeline.data, statuses)}
        />
      ) : (
        <EmptyState
          className="h-full"
          icon={
            <Mascot
              spec={{ seed: 'no-pipe', shape: 'bean', hue: 'iris', accessory: 'none' }}
              size="xl"
            />
          }
          title={t('pipelines.notFound')}
          description={t('pipelines.notFoundHint')}
        />
      )}
      {repo ? (
        <RightPanelContent>
          <RepoPanel repo={repo} />
        </RightPanelContent>
      ) : null}
    </CodeFrame>
  );
}
