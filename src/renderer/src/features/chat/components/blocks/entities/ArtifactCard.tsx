import type { Artifact } from '@/domain';
import { Button } from '@/design-system/primitives';
import { ArtifactThumbnail, openArtifact } from '@/features/agents';
import { services, useResource } from '@/services';
import { formatBytes, formatRelative } from '@/shared/lib/format';
import { BlockCard } from '../BlockCard';
import { useBlocksT } from '../use-blocks-t';
import { EntitySkeleton, EntityUnavailable } from './EntityState';
import { clockNow } from '@/shared/live';

export interface ArtifactCardProps {
  artifactId: string;
  agentId: string;
}

/** Something the agent made: a miniature of its content, title, summary, Open (shared viewer). */
export function ArtifactCard({ artifactId, agentId }: ArtifactCardProps) {
  const { t, i18n } = useBlocksT();
  const resource = useResource(async () => {
    const agent = await services.agents.get(agentId);
    const artifact = agent?.artifacts.find((item) => item.id === artifactId);
    return agent && artifact ? { agent, artifact } : undefined;
  }, [agentId, artifactId]);

  if (resource.status === 'loading') return <EntitySkeleton label={t('entity.loading')} />;
  if (!resource.data)
    return <EntityUnavailable text={t('entity.artifactUnavailable', { id: artifactId })} />;
  const { agent, artifact } = resource.data;
  const open = (item: Artifact) =>
    openArtifact(item, agent.artifacts, { mascot: agent.mascot, agentName: agent.name });

  return (
    <BlockCard narrow className="flex items-center gap-3 p-3 pr-3.5">
      <ArtifactThumbnail artifact={artifact} size="row" className="h-12 w-16 shrink-0 rounded-md" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate text-sm font-medium text-fg">{artifact.title}</p>
        <p className="line-clamp-1 text-xs text-fg-secondary">{artifact.summary}</p>
        <p className="text-xs text-fg-muted tabular">
          {t(`artifact.kind.${artifact.kind}`)} ·{' '}
          {formatRelative(artifact.updatedAt, new Date(clockNow()), i18n.language)}
          {artifact.sizeBytes ? ` · ${formatBytes(artifact.sizeBytes)}` : ''}
        </p>
      </div>
      <Button size="sm" variant="secondary" onClick={() => open(artifact)}>
        {t('common:actions.open')}
      </Button>
    </BlockCard>
  );
}
