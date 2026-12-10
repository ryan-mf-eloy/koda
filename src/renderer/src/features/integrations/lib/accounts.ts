import type { ID, Integration, IntegrationAccount } from '@/domain';

/**
 * Account logic for integrations. Every function is pure: it takes an integration and returns a
 * new one with `accounts` changed and the summary fields (`status`, `account`, `agentIds`,
 * `connectedAt`) recomputed.
 */

/** Default first, then oldest first. */
function ordered(accounts: IntegrationAccount[]): IntegrationAccount[] {
  return [...accounts].sort(
    (a, b) =>
      Number(b.isDefault) - Number(a.isDefault) || a.connectedAt.localeCompare(b.connectedAt),
  );
}

/** Exactly one default while any account exists: keep the current one, else the first healthy one. */
function withDefault(accounts: IntegrationAccount[]): IntegrationAccount[] {
  if (accounts.length === 0) return accounts;
  const current = accounts.find((account) => account.isDefault);
  const pick =
    current ?? accounts.find((account) => account.status === 'connected') ?? accounts[0]!;
  return accounts.map((account) => ({ ...account, isDefault: account.id === pick.id }));
}

/** Recompute the summary fields from `accounts`. */
export function summarize(integration: Integration): Integration {
  const accounts = ordered(withDefault(integration.accounts));
  const main = accounts[0];
  return {
    ...integration,
    accounts,
    status: !main
      ? 'available'
      : accounts.some((account) => account.status !== 'connected')
        ? 'needs-attention'
        : 'connected',
    account: main ? `${main.name} · ${main.handle}` : undefined,
    agentIds: [...new Set(accounts.flatMap((account) => account.agentIds))],
    connectedAt: accounts.map((account) => account.connectedAt).sort()[0],
  };
}

const update = (
  integration: Integration,
  change: (accounts: IntegrationAccount[]) => IntegrationAccount[],
) => summarize({ ...integration, accounts: change(integration.accounts) });

/** Adds an account. The first one becomes the default; `isDefault` on a later one takes over. */
export function addAccount(integration: Integration, account: IntegrationAccount): Integration {
  const first = integration.accounts.length === 0;
  const isDefault = first || account.isDefault;
  return update(integration, (accounts) => [
    ...accounts.map((item) => (isDefault ? { ...item, isDefault: false } : item)),
    { ...account, isDefault },
  ]);
}

/** Removes an account; if it was the default, the next healthy account takes over. */
export function removeAccount(integration: Integration, accountId: ID): Integration {
  return update(integration, (accounts) => accounts.filter((account) => account.id !== accountId));
}

export function setDefaultAccount(integration: Integration, accountId: ID): Integration {
  if (!integration.accounts.some((account) => account.id === accountId)) return integration;
  return update(integration, (accounts) =>
    accounts.map((account) => ({ ...account, isDefault: account.id === accountId })),
  );
}

/** A fresh sign-in for an expired or failing account. */
export function reconnectAccount(
  integration: Integration,
  accountId: ID,
  now = new Date().toISOString(),
): Integration {
  return update(integration, (accounts) =>
    accounts.map((account) =>
      account.id === accountId ? { ...account, status: 'connected', connectedAt: now } : account,
    ),
  );
}

/** Which agents may act through one account. */
export function setAccountAgents(
  integration: Integration,
  accountId: ID,
  agentIds: ID[],
): Integration {
  return update(integration, (accounts) =>
    accounts.map((account) =>
      account.id === accountId ? { ...account, agentIds: [...new Set(agentIds)] } : account,
    ),
  );
}

/** Takes an agent off every account (access set to Off). */
export function revokeAgent(integration: Integration, agentId: ID): Integration {
  return update(integration, (accounts) =>
    accounts.map((account) => ({
      ...account,
      agentIds: account.agentIds.filter((id) => id !== agentId),
    })),
  );
}

/** Lets an agent use the integration: through the default account unless it already has one. */
export function grantAgent(integration: Integration, agentId: ID): Integration {
  if (integration.agentIds.includes(agentId)) return integration;
  return update(integration, (accounts) =>
    accounts.map((account) =>
      account.isDefault ? { ...account, agentIds: [...account.agentIds, agentId] } : account,
    ),
  );
}

/** The single action a catalog row shows. */
export type RowAction =
  | { kind: 'connect' }
  | { kind: 'reconnect'; accountId: ID }
  | { kind: 'connected'; accounts: number };

export function rowAction(integration: Integration): RowAction {
  const broken = integration.accounts.find((account) => account.status !== 'connected');
  if (broken) return { kind: 'reconnect', accountId: broken.id };
  if (integration.accounts.length === 0) return { kind: 'connect' };
  return { kind: 'connected', accounts: integration.accounts.length };
}

/** Names the simulated sign-in hands back, per brand, before falling back to generic ones. */
const samples: Record<string, { name: string; handle: string }[]> = {
  github: [
    { name: 'Acme', handle: 'maya@acme.dev' },
    { name: 'Maya Costa', handle: '@maya-costa' },
    { name: 'Acme Labs', handle: '@acme-labs' },
  ],
  gitlab: [
    { name: 'Acme', handle: 'gitlab.com/acme' },
    { name: 'Maya Costa', handle: '@mayacosta' },
  ],
  slack: [
    { name: 'Acme', handle: 'acme.slack.com' },
    { name: 'Koda Community', handle: 'koda-community.slack.com' },
    { name: 'Design Guild', handle: 'design-guild.slack.com' },
  ],
  discord: [
    { name: 'Koda Community', handle: 'discord.gg/koda' },
    { name: 'Acme Players', handle: 'discord.gg/acme' },
  ],
};

const generic = [
  { name: 'Maya Costa', handle: 'maya@acme.dev' },
  { name: 'Maya Costa', handle: 'maya.costa@gmail.com' },
  { name: 'Acme Billing', handle: 'billing@acme.dev' },
  { name: 'Acme Labs', handle: 'labs@acme.dev' },
];

/** The account a simulated sign-in returns: the first sample not already connected. */
export function nextAccount(
  integration: Integration,
  now = new Date().toISOString(),
): IntegrationAccount {
  const taken = new Set(integration.accounts.map((account) => account.handle));
  const pool = [...(samples[integration.brand] ?? []), ...generic];
  const sample = pool.find((item) => !taken.has(item.handle)) ?? {
    name: 'Maya Costa',
    handle: `maya+${integration.accounts.length + 1}@acme.dev`,
  };
  return {
    id: `${integration.id}-${integration.accounts.length + 1}-${now}`,
    name: sample.name,
    handle: sample.handle,
    status: 'connected',
    connectedAt: now,
    agentIds: [],
    isDefault: integration.accounts.length === 0,
  };
}
