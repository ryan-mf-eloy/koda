import { useTranslation } from 'react-i18next';
import type { Agent, Skill } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import type { LibrarySection } from '../lib/skills';
import { SkillRow } from './SkillRow';

export interface SkillSectionViewProps {
  section: LibrarySection;
  agents: Agent[];
  meta: (skill: Skill) => string;
  onOpen: (skill: Skill) => void;
}

/** Plain heading (an agent's avatar and name for its own skills), then a two-column list. */
export function SkillSectionView({ section, agents, meta, onOpen }: SkillSectionViewProps) {
  const { t } = useTranslation('agents');
  const headingId = `skills-${section.id}`;
  const agent =
    section.kind === 'agent' ? agents.find((item) => item.id === section.agentId) : undefined;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <header className="flex items-center gap-2.5">
        {agent ? (
          <AgentAvatar agent={agent} size="sm" showStatus={false} animated={false} label={null} />
        ) : null}
        <h2 id={headingId} className="text-lg font-medium">
          {section.kind === 'agent'
            ? (agent?.name ?? section.agentId)
            : t(`skills.sections.${section.kind}`)}
        </h2>
      </header>
      <ul className="grid grid-cols-1 gap-x-10 gap-y-1 @2xl:grid-cols-2">
        {section.items.map((skill) => (
          <li key={skill.id} className="min-w-0">
            <SkillRow skill={skill} meta={meta(skill)} onOpen={() => onOpen(skill)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
