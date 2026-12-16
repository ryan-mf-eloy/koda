import type { Agent } from '@koda/contracts/entities/agent';
import { fail, optionalKey, record, result, str } from '../kernel';
import { removeKnowledge } from '../context/library';
import { clearAgentMemory } from '../context/memory';
import { forgetMemberships } from '../connections/accounts';
import { agentPage } from './lists';
import type { MockContext, MockHandlers } from './types';

const SCALARS = [
  'name',
  'role',
  'description',
  'mascot',
  'providerId',
  'modelId',
  'credentialId',
  'effort',
  'fallbackModelId',
  'fallbackAllowCrossing',
  'temperature',
  'maxOutputTokens',
  'autoCompact',
  'memoryEnabled',
  'knowledgeAutoInject',
  'disabledSkills',
] as const;

export function checkName(ctx: MockContext, id: string, name: unknown): void {
  if (typeof name !== 'string' || name.trim().length < 1 || name.length > 32)
    fail('agent.invalid', 'name');
  const taken = ctx.state.agents.some(
    (agent) =>
      agent.id !== id &&
      agent.state !== 'archived' &&
      agent.name.toLowerCase() === name.trim().toLowerCase(),
  );
  if (taken) fail('agent.name_taken', name);
}

/** Applies an `agents.update` patch (L10 §3.2): scalars replace, nested groups merge. */
function applyPatch(ctx: MockContext, agent: Agent, patch: Record<string, unknown>): Agent {
  if (patch.name !== undefined) checkName(ctx, agent.id, patch.name);
  const next: Agent = structuredClone(agent);
  const target = next as unknown as Record<string, unknown>;
  for (const key of SCALARS)
    if (patch[key] !== undefined) target[key] = structuredClone(patch[key]);
  if (patch.disabledSkills !== undefined)
    ctx.state.skills.setDisabled(agent.id, next.disabledSkills);
  if (typeof patch.instructions === 'string' && patch.instructions !== agent.instructions) {
    next.instructions = patch.instructions.trim();
    next.instructionsVersion = ctx.state.writeVersion(agent, next.instructions, 'user');
  }
  if (Array.isArray(patch.tools)) {
    const rows = new Map(next.tools.map((row) => [row.integrationId, row]));
    for (const row of patch.tools as Agent['tools']) rows.set(row.integrationId, row);
    next.tools = [...rows.values()];
  }
  if (patch.permissions !== undefined)
    next.permissions = { ...next.permissions, ...record(patch.permissions) };
  if (Array.isArray(patch.externalRuntimeAcks)) {
    next.permissions.externalRuntimeAcks =
      patch.externalRuntimeAcks as Agent['permissions']['externalRuntimeAcks'];
  }
  if (patch.storage !== undefined) next.storage = { ...next.storage, ...record(patch.storage) };
  if (patch.limits !== undefined) next.limits = { ...next.limits, ...record(patch.limits) };
  return next;
}

type AgentState = Agent['state'];

/**
 * L10 §5.11 for archive and delete: refused with `agent.is_lead` while the agent is the lead and
 * another non-archived agent exists; the last one clears the setting.
 */
function releaseLead(ctx: MockContext, agent: Agent): void {
  if (ctx.state.setting('workspace.leadAgentId') !== agent.id) return;
  const others = ctx.state.agents.filter((row) => row.id !== agent.id && row.state !== 'archived');
  if (others.length > 0) fail('agent.is_lead');
  ctx.state.settings.set('workspace.leadAgentId', null);
  ctx.kernel.change('settings', 'workspace.leadAgentId');
}

/** One state-machine edge of L10 §4.1. */
function transition(path: string, from: readonly AgentState[], to: AgentState) {
  return (input: Record<string, unknown>, ctx: MockContext) =>
    ctx.kernel.once(optionalKey(input), path, () => {
      const agent = ctx.state.agent(str(input, 'id'));
      if (!from.includes(agent.state)) fail('agent.invalid_transition', `${agent.state} → ${to}`);
      if (to === 'archived') releaseLead(ctx, agent);
      const seq = ctx.state.putAgent({ ...agent, state: to });
      return result(ctx.state.agent(agent.id), seq);
    });
}

export const agentHandlers: MockHandlers = {
  'agents.list': (input, ctx) => agentPage(ctx, input),
  'agents.get': (input, ctx) => ctx.state.agent(str(input, 'id')),
  'agents.update': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'agents.update', () => {
      const agent = ctx.state.agent(str(input, 'id'));
      if (input.rev !== agent.rev) fail('db.conflict', `rev ${String(input.rev)} ≠ ${agent.rev}`);
      const seq = ctx.state.putAgent(applyPatch(ctx, agent, record(input.patch)));
      return result(ctx.state.agent(agent.id), seq);
    }),
  'agents.pause': transition('agents.pause', ['active'], 'paused'),
  'agents.resume': transition('agents.resume', ['paused'], 'active'),
  'agents.archive': transition('agents.archive', ['active', 'paused'], 'archived'),
  'agents.unarchive': transition('agents.unarchive', ['archived'], 'active'),
  'agents.delete': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'agents.delete', () => {
      const agent = ctx.state.agent(str(input, 'id'));
      // L10 §5.4: compared after trim, case-sensitive, like the Core.
      if (str(input, 'confirmName').trim() !== agent.name) fail('agent.confirm_mismatch');
      releaseLead(ctx, agent);
      forgetMemberships(ctx, agent.id);
      clearAgentMemory(ctx.state, agent.id);
      removeKnowledge(ctx.state, ctx.state.knowledge.owned(agent.id));
      ctx.state.agents = ctx.state.agents.filter((candidate) => candidate.id !== agent.id);
      return result({ ok: true }, ctx.kernel.change('agents', agent.id, 'delete'));
    }),
  'agents.reorder': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'agents.reorder', () => {
      // L10 §3.2: `ids` is exactly the non-archived agents, in the new order.
      const ids = Array.isArray(input.ids) ? input.ids.map(String) : [];
      const live = ctx.state.agents.filter((agent) => agent.state !== 'archived');
      const known = new Set<string>(live.map((agent) => agent.id));
      if (
        new Set(ids).size !== ids.length ||
        ids.length !== live.length ||
        ids.some((id) => !known.has(id))
      )
        fail('agent.invalid', 'order');
      const listed = ids.map((id) => ctx.state.agent(id));
      const rest = ctx.state.agents.filter((agent) => !known.has(agent.id));
      ctx.state.agents = [...listed, ...rest];
      return result({ ok: true }, ctx.kernel.change('agents', null, 'invalidate'));
    }),
};
