import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { AgentView } from '@/services';
import { BrandIcon } from '@/design-system/brands';
import { ComingSoon, Timestamp, toast } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import { ArtifactThumbnail } from '../artifacts/ArtifactThumbnail';
import { useDeleteArtifacts } from '../artifacts/use-delete-artifacts';
import { useFormatLabel } from '../artifacts/use-format-label';
import { ArtifactViewer } from '../artifacts/viewer/ArtifactViewer';
import { hasAgentCollection } from '../lib/counts';
import { queryArtifacts } from '../lib/artifacts';
import { applyAgentEdit } from '../store/agent-writes';
import { KnowledgeKindIcon } from '../common/KnowledgeKindIcon';
import { KnowledgeStatus } from '../common/KnowledgeStatus';
import { PanelSection } from './PanelSection';

export interface HomeFilesTabProps {
  agent: AgentView;
  /** Rendered above the agent's own files (e.g. what was shared in the open conversation). */
  sharedFiles?: ReactNode;
}

export function HomeFilesTab({ agent, sharedFiles }: HomeFilesTabProps) {
  const { t } = useTranslation('agents');
  const format = useFormatLabel();
  const [openId, setOpenId] = useState<string | null>(null);
  const artifacts = queryArtifacts(agent.artifacts, { sort: 'updated' });
  // Changes apply at once; start from the latest agent so undo works after other edits.
  const latest = useRef(agent);
  useEffect(() => {
    latest.current = agent;
  }, [agent]);
  const remove = useDeleteArtifacts((recipe) => {
    const base = latest.current;
    const next = recipe(base);
    latest.current = next;
    void applyAgentEdit(base, next).catch(() => undefined);
  });
  return (
    <div className="flex flex-col gap-5">
      {sharedFiles}
      <PanelSection
        title={t('home.artifacts')}
        count={agent.artifacts.length}
        action={
          <Link
            to={`/agents/${agent.id}?section=artifacts`}
            className="text-xs text-fg-muted hover:text-fg"
          >
            {t('common:actions.viewAll')}
          </Link>
        }
      >
        {!hasAgentCollection(agent.artifacts) ? (
          <ComingSoon />
        ) : agent.artifacts.length === 0 ? (
          <p className="px-2 text-xs text-fg-muted">{t('home.noArtifacts')}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {artifacts.map((artifact) => (
              <li key={artifact.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(artifact.id)}
                  className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <ArtifactThumbnail
                    artifact={artifact}
                    size="row"
                    className="h-8 w-11 shrink-0 rounded-md"
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm">{artifact.title}</span>
                    <span className="truncate text-xs text-fg-muted tabular">
                      {format(artifact)} · {formatBytes(artifact.sizeBytes)}
                    </span>
                  </span>
                  <Timestamp date={artifact.updatedAt} className="shrink-0 self-start text-xs" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <ArtifactViewer
          artifacts={artifacts}
          openId={openId}
          onOpenIdChange={setOpenId}
          mascot={agent.mascot}
          agentName={agent.name}
          onDownload={(artifact) =>
            toast({ tone: 'success', title: t('artifacts.downloaded', { name: artifact.title }) })
          }
          onReveal={(artifact) =>
            toast({ title: t('artifacts.revealed'), description: artifact.path })
          }
          onDelete={remove.request}
        />
        {remove.dialog}
      </PanelSection>

      <PanelSection title={t('home.knowledge')} count={agent.knowledge.length}>
        {!hasAgentCollection(agent.knowledge) ? (
          <ComingSoon />
        ) : agent.knowledge.length === 0 ? (
          <p className="px-2 text-xs text-fg-muted">{t('home.noKnowledge')}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {agent.knowledge.map((item) => (
              <li key={item.id} className="flex h-row items-center gap-2.5 px-2 text-sm">
                {item.source ? (
                  <BrandIcon brand={item.source.brand} size={16} color label={null} />
                ) : (
                  <KnowledgeKindIcon kind={item.kind} />
                )}
                <span className="min-w-0 flex-1 truncate" title={item.location}>
                  {item.name}
                </span>
                {item.sizeBytes ? (
                  <span className="hidden shrink-0 text-xs text-fg-muted tabular @xs:inline">
                    {formatBytes(item.sizeBytes)}
                  </span>
                ) : null}
                <KnowledgeStatus item={item} compact />
              </li>
            ))}
          </ul>
        )}
      </PanelSection>
    </div>
  );
}
