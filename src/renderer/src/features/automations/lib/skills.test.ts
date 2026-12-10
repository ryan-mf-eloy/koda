import { describe, expect, it } from 'vitest';
import type { Agent, Skill } from '@/domain';
import { skillsForAgent } from './skills';

const skill = (id: string, scope: Skill['scope'], agentId?: string) =>
  ({ id, name: id, scope, agentId }) as Skill;
const library = [
  skill('global-a', 'global'),
  skill('global-b', 'global'),
  skill('nova-own', 'agent', 'nova'),
  skill('rune-own', 'agent', 'rune'),
];

describe('skillsForAgent', () => {
  it('offers library skills the agent keeps on and its own skills', () => {
    const nova = { id: 'nova', disabledSkills: ['global-b'] } as unknown as Agent;
    expect(skillsForAgent(library, nova).map((item) => item.id)).toEqual(['global-a', 'nova-own']);
  });

  it('offers only library skills without an agent', () => {
    expect(skillsForAgent(library, undefined).map((item) => item.id)).toEqual([
      'global-a',
      'global-b',
    ]);
  });
});
