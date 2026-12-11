import type { Agent } from '@koda/contracts/entities/agent';
import { starterTeam } from '../../../mocks/onboarding';
import { fail, record, result, str } from '../kernel';
import { newAgent, newConversation } from '../seed';
import type { MockContext, MockHandlers } from './types';

/** Agents each onboarding run created, by starter id (`onboarding_created_agents`, L10 §5.10). */
const runs = new WeakMap<MockContext['state'], Map<string, Map<string, Agent['id']>>>();

function runOf(ctx: MockContext, key: string): Map<string, Agent['id']> {
  let all = runs.get(ctx.state);
  if (!all) {
    all = new Map();
    runs.set(ctx.state, all);
  }
  let run = all.get(key);
  if (!run) {
    run = new Map();
    all.set(key, run);
  }
  return run;
}

function freeName(ctx: MockContext, name: string): string {
  const taken = (candidate: string) =>
    ctx.state.agents.some((agent) => agent.name.toLowerCase() === candidate.toLowerCase());
  if (!taken(name)) return name;
  let n = 2;
  while (taken(`${name} ${n}`)) n += 1;
  return `${name} ${n}`;
}

function createStarter(ctx: MockContext, id: string, name: string, role: string): Agent['id'] {
  const starter = starterTeam.find((candidate) => candidate.id === id);
  if (!starter) fail('agent.invalid', id);
  const at = ctx.kernel.iso();
  const agentId = ctx.kernel.newId('agt');
  ctx.state.putAgent(
    newAgent(agentId, at, {
      name: freeName(ctx, name),
      role,
      mascot: starter.mascot,
      modelStatus: 'missing',
    }),
  );
  const dm = newConversation(ctx.kernel.newId('cnv'), at, { agentIds: [agentId] });
  ctx.state.putConversation(dm, true);
  if (ctx.state.setting('workspace.leadAgentId') === null || id === 'lead') {
    ctx.state.settings.set('workspace.leadAgentId', agentId);
    ctx.kernel.change('settings', 'workspace.leadAgentId');
  }
  return agentId;
}

/**
 * `onboarding.starterTeam` / `onboarding.createTeam` (L10 §5.10). A repeat in the same run
 * creates newly picked starters, keeps the others and archives the ones deselected.
 */
export const onboardingHandlers: MockHandlers = {
  'onboarding.starterTeam': () => starterTeam.map((starter) => ({ ...starter })),
  'onboarding.createTeam': (input, ctx) => {
    const key = str(input, 'idempotencyKey');
    const picks = Array.isArray(input.starters) ? input.starters.map(record) : [];
    if (picks.length === 0) fail('rpc.invalid_input', 'starters');
    const run = runOf(ctx, key);
    const ids = picks.map((pick) => {
      const starter = str(pick, 'id');
      const known = run.get(starter);
      if (known) {
        const agent = ctx.state.agent(known);
        if (agent.state === 'archived') ctx.state.putAgent({ ...agent, state: 'active' });
        return known;
      }
      const created = createStarter(ctx, starter, str(pick, 'name'), str(pick, 'role'));
      run.set(starter, created);
      return created;
    });
    for (const [starter, agentId] of run) {
      if (picks.some((pick) => pick['id'] === starter)) continue;
      const agent = ctx.state.agent(agentId);
      if (agent.state !== 'archived') ctx.state.putAgent({ ...agent, state: 'archived' });
    }
    return result(
      ids.map((id) => ctx.state.agent(id)),
      ctx.kernel.change('agents', null, 'invalidate'),
    );
  },
};
