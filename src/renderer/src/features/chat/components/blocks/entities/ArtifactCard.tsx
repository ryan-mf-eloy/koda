import {
  FileCode2,
  FileText,
  Image,
  LayoutTemplate,
  Presentation,
  Sheet,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import type { Artifact } from '@/domain';
import { Button } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { formatBytes, formatRelative } from '@/shared/lib/format';
import { BlockCard } from '../BlockCard';
import { useBlocksT } from '../use-blocks-t';
import { ArtifactDrawer } from './ArtifactDrawer';
import { EntitySkeleton, EntityUnavailable } from './EntityState';

export const artifactIcons: Record<Artifact['kind'], LucideIcon> = {
  document: FileText,
  page: LayoutTemplate,
  code: FileCode2,
  image: Image,
  sheet: Sheet,
  slides: Presentation,
};

export interface ArtifactCardProps {
  artifactId: string;
  agentId: string;
}

/** Something the agent made: kind icon, title, summary, Open (side sheet). */
export function ArtifactCard({ artifactId, agentId }: ArtifactCardProps) {
  const { t, i18n } = useBlocksT();
  const [open, setOpen] = useState(false);
  const resource = useResource(async () => {
    const agent = await services.agents.get(agentId);
    const artifact = agent?.artifacts.find((item) => item.id === artifactId);
    return agent && artifact ? { agent, artifact } : undefined;
  }, [agentId, artifactId]);

  if (resource.status === 'loading') return <EntitySkeleton label={t('entity.loading')} />;
  if (!resource.data)
    return <EntityUnavailable text={t('entity.artifactUnavailable', { id: artifactId })} />;
  const { agent, artifact } = resource.data;
  const Icon = artifactIcons[artifact.kind];

  return (
    <BlockCard narrow className="flex items-center gap-3 p-3 pr-3.5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-inset text-fg-secondary">
        <Icon strokeWidth={1.75} className="size-4.5" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate text-sm font-medium text-fg">{artifact.title}</p>
        <p className="line-clamp-1 text-xs text-fg-secondary">{artifact.summary}</p>
        <p className="text-xs text-fg-muted tabular">
          {t(`artifact.kind.${artifact.kind}`)} ·{' '}
          {formatRelative(artifact.updatedAt, new Date(), i18n.language)}
          {artifact.sizeBytes ? ` · ${formatBytes(artifact.sizeBytes)}` : ''}
        </p>
      </div>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {t('common:actions.open')}
      </Button>
      <ArtifactDrawer artifact={artifact} agent={agent} open={open} onOpenChange={setOpen} />
    </BlockCard>
  );
}
