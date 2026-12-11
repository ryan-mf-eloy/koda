import type { KodaClient } from '@koda/contracts/rpc';

/** The onboarding run of the seed (an `idempotencyKey`, L10 §5.10). */
export const SEED_RUN = '01JM0CK0000000000000SEED01';

/** The starters the seed creates: the three the onboarding screen preselects (L10 §5.10). */
export const SEED_STARTERS = ['lead', 'builder', 'reviewer'] as const;

/**
 * Brings a fresh backend to the same starting state on both legs through public procedures only
 * (L28 §5.4): the onboarding starter team, as a first run creates it. The mock starts empty
 * (`?seed=empty`) and a real Core starts with a fresh data dir, so after this both hold the three
 * starters, the lead set to the `lead` starter and one DM per agent.
 */
export async function seedTeam(client: KodaClient): Promise<void> {
  const starters = await client.onboarding.starterTeam({});
  const chosen = starters
    .filter((starter) => (SEED_STARTERS as readonly string[]).includes(starter.id))
    .map(({ id, name, role }) => ({ id, name, role }));
  await client.onboarding.createTeam({ starters: chosen, idempotencyKey: SEED_RUN });
}

/**
 * The agent a scenario drives: the first listed agent that is not the workspace lead, so archive
 * and delete reach their own rules rather than `agent.is_lead` (L10 §5.11).
 */
export async function drivenAgent(client: KodaClient) {
  const [page, settings] = await Promise.all([client.agents.list({}), client.settings.all({})]);
  const lead = settings.workspace['workspace.leadAgentId'];
  const agent = page.items.find((row) => row.id !== lead);
  if (!agent) throw new Error('the backend has no non-lead agent to drive');
  return client.agents.get({ id: agent.id });
}
