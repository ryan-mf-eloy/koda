import { useMemo } from 'react';
import type { Agent, Skill } from '@/domain';
import { services, useResource } from '@/services';

/** Skills an agent can load: library skills it hasn't switched off, plus its own. */
export function skillsForAgent(skills: Skill[], agent: Agent | undefined): Skill[] {
  if (!agent) return skills.filter((skill) => skill.scope === 'global');
  return skills.filter((skill) =>
    skill.scope === 'agent' ? skill.agentId === agent.id : !agent.disabledSkills.includes(skill.id),
  );
}

/** The skill library, narrowed to what `agent` can use. */
export function useAgentSkills(agent: Agent | undefined): Skill[] {
  const library = useResource(() => services.skills.list(), []);
  return useMemo(() => skillsForAgent(library.data ?? [], agent), [library.data, agent]);
}
