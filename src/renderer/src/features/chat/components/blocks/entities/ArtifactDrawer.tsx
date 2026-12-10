import { Link } from 'react-router';
import type { Agent, Artifact } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { Button, Drawer, Skeleton } from '@/design-system/primitives';
import { formatBytes, formatRelative } from '@/shared/lib/format';
import { useBlocksT } from '../use-blocks-t';

export interface ArtifactDrawerProps {
  artifact: Artifact;
  agent: Agent;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Side sheet previewing an artifact, with a link to the agent that made it. */
export function ArtifactDrawer({ artifact, agent, open, onOpenChange }: ArtifactDrawerProps) {
  const { t, i18n } = useBlocksT();
  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={artifact.title}
      description={t(`artifact.kind.${artifact.kind}`)}
      closeLabel={t('common:actions.close')}
      footer={
        <Button asChild variant="secondary">
          <Link to={`/agents/${agent.id}`}>{t('artifact.openAgent', { name: agent.name })}</Link>
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 text-xs text-fg-muted">
          <AgentAvatar agent={agent} size="sm" label={null} />
          <span className="text-fg-secondary">{agent.name}</span>
          <span>· {formatRelative(artifact.updatedAt, new Date(), i18n.language)}</span>
          {artifact.sizeBytes ? <span>· {formatBytes(artifact.sizeBytes)}</span> : null}
        </div>
        <p className="text-base text-fg-secondary">{artifact.summary}</p>
        <div className="flex flex-col gap-3 rounded-lg border border-line bg-inset p-4" aria-hidden>
          <Skeleton className="h-4 w-2/3 animate-none" />
          <Skeleton className="h-3 w-full animate-none" />
          <Skeleton className="h-3 w-11/12 animate-none" />
          <Skeleton className="h-3 w-4/5 animate-none" />
          <Skeleton className="mt-3 h-24 w-full animate-none" />
          <Skeleton className="h-3 w-3/4 animate-none" />
        </div>
      </div>
    </Drawer>
  );
}
