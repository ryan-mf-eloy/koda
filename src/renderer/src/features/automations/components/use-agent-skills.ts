import { useMemo } from 'react';
import type { Agent, Skill } from '@/domain';
import { services, useResource } from '@/services';
import { skillsForAgent } from '../lib/skills';

/** The skill library, narrowed to what `agent` can use. */
export function useAgentSkills(agent: Agent | undefined): Skill[] {
  const library = useResource(() => services.skills.list(), []);
  return useMemo(() => skillsForAgent(library.data ?? [], agent), [library.data, agent]);
}
