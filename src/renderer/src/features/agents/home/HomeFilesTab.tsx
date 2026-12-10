import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent } from '@/domain';
import { Timestamp } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import { ArtifactKindIcon } from '../common/ArtifactKindIcon';
import { KnowledgeKindIcon } from '../common/KnowledgeKindIcon';
import { KnowledgeStatus } from '../common/KnowledgeStatus';
import { PanelSection } from './PanelSection';

export interface HomeFilesTabProps {
  agent: Agent;
}

export function HomeFilesTab({ agent }: HomeFilesTabProps) {
  const { t } = useTranslation('agents');
  return (
    <div className="flex flex-col gap-5">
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
        {agent.artifacts.length === 0 ? (
          <p className="px-2 text-xs text-fg-muted">{t('home.noArtifacts')}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {agent.artifacts.map((artifact) => (
              <li key={artifact.id}>
                <Link
                  to={`/agents/${agent.id}?section=artifacts&artifact=${artifact.id}`}
                  className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-hover"
                >
                  <ArtifactKindIcon kind={artifact.kind} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm">{artifact.title}</span>
                    <span className="truncate text-xs text-fg-muted">{artifact.summary}</span>
                  </span>
                  <Timestamp date={artifact.updatedAt} className="shrink-0 self-start text-xs" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PanelSection>

      <PanelSection title={t('home.knowledge')} count={agent.knowledge.length}>
        {agent.knowledge.length === 0 ? (
          <p className="px-2 text-xs text-fg-muted">{t('home.noKnowledge')}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {agent.knowledge.map((item) => (
              <li key={item.id} className="flex h-row items-center gap-2.5 px-2 text-sm">
                <KnowledgeKindIcon kind={item.kind} />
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
