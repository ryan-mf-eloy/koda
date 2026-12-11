import { KodaError } from '@koda/contracts/errors';
import type { Role } from '@koda/contracts/entities/model';
import type { ProviderBrand } from '@koda/contracts/entities/provider';
import type { Model as LegacyModel } from '@/domain';
import { fail } from './kernel';
import { catalogueEntries, modelRow } from './providers-seed';
import type { MockConnection, MockModel, MockProviders } from './providers-state';
import type { MockState } from './state';

/** L04 §5.12 caps. */
export const LIMITS = { connections: 64, credentials: 8, enabledModels: 200, firstEnable: 6 };

export function limitReached(limit: string): never {
  throw new KodaError('provider.limit_reached', { params: { limit } });
}

/** What a connection's source lists (§5.1): the catalogue, or its local server's models. */
function listing(providers: MockProviders, connection: MockConnection): LegacyModel[] {
  const catalogue = catalogueEntries(connection.brand);
  if (connection.brand !== 'ollama') return catalogue;
  const server = providers.localServers.find((row) => row.brand === connection.brand);
  const slugs = server?.slugs ?? [];
  return slugs.map(
    (slug) =>
      catalogue.find((model) => model.slug === slug) ?? {
        id: slug,
        providerId: connection.id,
        name: slug,
        slug,
        contextWindow: 8_192,
        inputPricePerMTok: 0,
        outputPricePerMTok: 0,
        capabilities: ['tools'],
        enabled: true,
        tier: 'local',
        efforts: [],
        available: true,
        profileSource: 'local-server',
        kind: 'chat',
      },
  );
}

/** §5.4 step 4: on first connect enable up to 6 non-deprecated flagship/balanced/fast models. */
function firstEnable(brand: ProviderBrand, rows: MockModel[]): void {
  if (brand === 'openrouter') return;
  if (brand === 'ollama') {
    for (const row of rows) row.enabled = true;
    return;
  }
  rows
    .filter((row) => row.profile.tier !== 'local' && !row.profile.deprecated)
    .slice(0, LIMITS.firstEnable)
    .forEach((row) => (row.enabled = true));
}

/**
 * Model sync (L04 §5.4): upsert the listed slugs, mark unlisted rows `available = false`, enable
 * on first connect only. Idempotent: an unchanged listing changes nothing.
 */
export function syncConnection(
  providers: MockProviders,
  connection: MockConnection,
  now: number,
): { added: number; removed: number; updated: number } {
  const listed = listing(providers, connection);
  const existing = providers.modelsOf(connection.id);
  const first = connection.modelsSyncedAt === null;
  let added = 0;
  let removed = 0;
  let updated = 0;
  const fresh: MockModel[] = [];
  for (const model of listed) {
    const id = `${connection.id}:${model.slug}`;
    const row = existing.find((candidate) => candidate.id === id);
    if (!row) {
      const next = modelRow(connection.id, connection.brand, model, false);
      providers.models.push(next);
      fresh.push(next);
      added += 1;
    } else if (!row.available) {
      row.available = true;
      updated += 1;
    }
  }
  for (const row of existing) {
    if (row.available && !listed.some((model) => `${connection.id}:${model.slug}` === row.id)) {
      row.available = false;
      removed += 1;
    }
  }
  if (first) firstEnable(connection.brand, fresh);
  connection.modelsSyncedAt = now;
  return { added, removed, updated };
}

/** L04 §5.8: the first enabled flagship of a connection, else its first enabled model. */
function flagshipOf(providers: MockProviders, connectionId: string): MockModel | undefined {
  const enabled = providers.modelsOf(connectionId).filter((row) => row.enabled && row.available);
  return enabled.find((row) => row.profile.tier === 'flagship') ?? enabled[0];
}

/** On a first connection: fill null `chat` and `coding` defaults (§5.8, R99). */
export function fillDefaults(providers: MockProviders, connectionId: string): boolean {
  const model = flagshipOf(providers, connectionId);
  if (!model) return false;
  let changed = false;
  for (const role of ['chat', 'coding'] as const) {
    if (providers.defaults[role] === null) {
      providers.defaults = { ...providers.defaults, [role]: model.id };
      changed = true;
    }
  }
  return changed;
}

/**
 * After a connection or its models go away (§5.8): `chat`/`coding` re-resolve to the first
 * flagship of the first connected connection, `fast`/`title` and the fallback become null.
 */
export function reresolveDefaults(providers: MockProviders): void {
  const exists = (id: string | null) =>
    id !== null && providers.models.some((row) => row.id === id);
  const next = { ...providers.defaults, fallback: { ...providers.defaults.fallback } };
  const firstConnected = providers.connections.find(
    (row) => providers.status(row) === 'connected' && flagshipOf(providers, row.id),
  );
  const replacement = firstConnected
    ? (flagshipOf(providers, firstConnected.id)?.id ?? null)
    : null;
  for (const role of ['chat', 'coding', 'fast', 'title'] as Role[]) {
    if (exists(next[role])) continue;
    next[role] = role === 'chat' || role === 'coding' ? replacement : null;
  }
  if (!exists(next.fallback.modelId)) next.fallback.modelId = null;
  providers.defaults = next;
}

/** Agents whose credential pin is one of `credentialIds` (L04 §5.2). */
export function pinnedAgents(state: MockState, credentialIds: readonly string[]) {
  return state.agents.filter(
    (agent) => agent.credentialId !== null && credentialIds.includes(agent.credentialId),
  );
}

/** Clears the pins of `agents` (forced removal) and returns their ids. */
export function unpin(state: MockState, credentialIds: readonly string[]): `agt_${string}`[] {
  const agents = pinnedAgents(state, credentialIds);
  for (const agent of agents) state.putAgent({ ...agent, credentialId: null });
  return agents.map((agent) => agent.id);
}

/** L04 §7: `http` only for loopback, RFC 1918, `.local` and 100.64.0.0/10 hosts. */
export function isPrivateHost(host: string): boolean {
  const name = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (name === 'localhost' || name === '::1' || name.endsWith('.local')) return true;
  const parts = name.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  const [a = 0, b = 0] = parts;
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** A base URL as stored: `http(s)` only, no userinfo (`provider.invalid_url`). */
export function checkBaseUrl(value: unknown): string {
  if (typeof value !== 'string') fail('provider.invalid_url');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    fail('provider.invalid_url', value);
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password)
    fail('provider.invalid_url', value);
  return value;
}
