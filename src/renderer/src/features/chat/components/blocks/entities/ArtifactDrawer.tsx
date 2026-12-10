import { EyeOff } from 'lucide-react';
import { Link } from 'react-router';
import type { Agent, Artifact } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { Button, Drawer } from '@/design-system/primitives';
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
          <AgentAvatar agent={agent} size="sm" showStatus={false} animated={false} label={null} />
          <span className="text-fg-secondary">{agent.name}</span>
          <span>· {formatRelative(artifact.updatedAt, new Date(), i18n.language)}</span>
          {artifact.sizeBytes ? <span>· {formatBytes(artifact.sizeBytes)}</span> : null}
        </div>
        <p className="text-base text-fg-secondary">{artifact.summary}</p>
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line-strong px-6 py-10 text-center">
          <EyeOff strokeWidth={1.75} className="size-5 text-fg-muted" aria-hidden />
          <p className="text-sm font-medium text-fg">{t('artifact.noPreview')}</p>
          <p className="max-w-64 text-xs text-fg-muted">
            {t('artifact.noPreviewHint', { name: agent.name })}
          </p>
        </div>
      </div>
    </Drawer>
  );
}
