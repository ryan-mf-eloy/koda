import type { Agent, Skill } from '@/domain';

/** Skills an agent can load: library skills it hasn't switched off, plus its own. */
export function skillsForAgent(skills: Skill[], agent: Agent | undefined): Skill[] {
  if (!agent) return skills.filter((skill) => skill.scope === 'global');
  return skills.filter((skill) =>
    skill.scope === 'agent' ? skill.agentId === agent.id : !agent.disabledSkills.includes(skill.id),
  );
}
