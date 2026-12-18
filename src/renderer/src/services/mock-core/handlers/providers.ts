import { addLogin, providerRuntime } from '../runtimes/credentials';
import { registerProviderAgent } from '../runtimes/acp';
import { hashOf } from '../connections/config';
import { KodaError } from '@koda/contracts/errors';
import type { CredentialKind, ProviderBrand } from '@koda/contracts/entities/provider';
import { BRANDS, catalogApiBrand } from '@koda/contracts/providers/brands';
import { fail, optionalKey, record, result, str } from '../kernel';
import {
  LIMITS,
  afterTest,
  applyTest,
  limitReached,
  pinnedAgents,
  reresolveDefaults,
  unpin,
} from '../providers-ops';
import { assertKeyAllowed, checkBaseUrl } from '../provider-urls';
import { catalogueEntries } from '../providers-seed';
import type {
  CredentialId,
  MockConnection,
  MockCredential,
  MockProviders,
} from '../providers-state';
import type { MockContext, MockHandler, MockHandlers } from './types';

/**
 * `providers.*` connections and credentials (L04 §3, §5.1, §5.2, §5.12) on the mock Core. Keys
 * arrive only as `secretFormId` (the Secure Form of `handlers/secrets.ts`); views carry `masked`.
 */

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Every command honours `idempotencyKey` (L01 §5.10). */
function command(path: string, run: (input: Record<string, unknown>, ctx: MockContext) => unknown) {
  const handler: MockHandler = (input, ctx) => {
    const key = optionalKey(input);
    // ACP registration is asynchronous. Cache successful replies only, scoped to this client and payload.
    if (path === 'providers.addConnection' && key)
      return hashOf([path, input]).then((digest) =>
        ctx.kernel.writeOnce(ctx.clientId + '\0' + key, digest, () => run(input, ctx)),
      );
    return ctx.kernel.once(key, path, () => run(input, ctx));
  };
  return handler;
}

function addConnection(input: Record<string, unknown>, ctx: MockContext) {
  const providers = ctx.state.providers;
  const kind = str(input, 'kind');
  if (kind === 'acp') return registerProviderAgent(input, ctx);
  if (providers.connections.length >= LIMITS.connections) limitReached('connections');
  const name = str(input, 'name').trim();
  if (providers.connections.some((row) => sameName(row.name, name))) fail('provider.name_taken');
  const brand = (
    kind === 'catalog'
      ? str(input, 'brand')
      : typeof input.brand === 'string'
        ? input.brand
        : 'custom'
  ) as ProviderBrand;
  if (!Object.hasOwn(BRANDS, brand) || (kind === 'catalog' && !catalogApiBrand(brand)))
    fail('rpc.invalid_input', 'brand');
  const baseUrl = input.baseUrl === undefined ? null : checkBaseUrl(input.baseUrl);
  if (kind !== 'catalog' && baseUrl === null) fail('provider.invalid_url', 'baseUrl');
  const connection: MockConnection = {
    id: ctx.kernel.newId('prv'),
    brand,
    name,
    baseUrl,
    enabled: true,
    removable: true,
    maxInFlight: 4,
    maxConcurrentRuns: null,
    defaultCredentialId: null,
    modelsSyncedAt: null,
    usage: [],
  };
  providers.connections.push(connection);
  return result(providers.providerView(connection), providers.touch(connection.id));
}

function updateConnection(input: Record<string, unknown>, ctx: MockContext) {
  const providers = ctx.state.providers;
  const connection = providers.connection(input.id);
  if (typeof input.name === 'string') {
    const name = input.name.trim();
    if (providers.connections.some((row) => row !== connection && sameName(row.name, name)))
      fail('provider.name_taken');
    connection.name = name;
  }
  if (input.baseUrl !== undefined) moveBaseUrl(providers, connection, input.baseUrl);
  if (typeof input.enabled === 'boolean') connection.enabled = input.enabled;
  if (typeof input.maxInFlight === 'number') connection.maxInFlight = input.maxInFlight;
  if (input.maxConcurrentRuns === null || typeof input.maxConcurrentRuns === 'number')
    connection.maxConcurrentRuns = input.maxConcurrentRuns;
  return result(providers.providerView(connection), providers.touch(connection.id));
}

/**
 * L04 §3, §7: a stored API key is bound to its connection's origin. Moving the effective base URL
 * to another origin while an `api-key` credential exists fails `provider.key_origin_changed`;
 * any move of the effective URL makes the tested credentials `untested` (§4.1).
 */
function moveBaseUrl(providers: MockProviders, connection: MockConnection, raw: unknown): void {
  if (raw === null && connection.brand === 'custom') fail('provider.invalid_url', 'missing');
  const next = raw === null ? null : checkBaseUrl(raw);
  const effective = (url: string | null) => url ?? BRANDS[connection.brand].defaultBaseUrl;
  const keyed = providers.credentialsOf(connection.id).some((row) => row.kind === 'api-key');
  const to = effective(next);
  if (keyed && to !== null) {
    assertKeyAllowed(to);
    if (originOf(to) !== originOf(effective(connection.baseUrl)))
      fail('provider.key_origin_changed');
  }
  if (to !== effective(connection.baseUrl)) {
    for (const row of providers.credentialsOf(connection.id))
      if (row.status === 'ok' || row.status === 'error') row.status = 'untested';
  }
  connection.baseUrl = next;
}

function originOf(url: string | null): string | null {
  if (url === null) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function removeConnection(input: Record<string, unknown>, ctx: MockContext) {
  const providers = ctx.state.providers;
  const connection = providers.connection(input.id);
  if (!connection.removable) fail('provider.not_removable');
  const credentialIds = providers.credentialsOf(connection.id).map((row) => row.id);
  const pinned = pinnedAgents(ctx.state, credentialIds);
  if (pinned.length > 0 && input.force !== true)
    throw new KodaError('provider.in_use', {
      params: { agents: pinned.map((a) => a.name).join(', ') },
    });
  const unpinnedAgents = unpin(ctx.state, credentialIds);
  for (const [id, agent] of ctx.state.runtimes.agents) {
    if (agent.connectionId !== connection.id) continue;
    ctx.state.runtimes.agents.delete(id);
    ctx.state.runtimes.detected.delete(`acp:${agent.id}`);
  }
  drop(providers.credentials, (row) => row.connectionId === connection.id);
  drop(providers.models, (row) => row.connectionId === connection.id);
  drop(providers.connections, (row) => row.id === connection.id);
  reresolveDefaults(providers);
  return result({ ok: true, unpinnedAgents }, providers.touch(connection.id));
}

function drop<T>(rows: T[], match: (row: T) => boolean): void {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (row !== undefined && match(row)) rows.splice(index, 1);
  }
}

/** Claims a submitted Secure Form (L03 §5.4): only its hint and scripted outcome are kept. */
function claimForm(ctx: MockContext, formId: unknown) {
  const form = typeof formId === 'string' ? ctx.state.providers.forms.get(formId) : undefined;
  if (
    !form ||
    form.clientId !== ctx.clientId ||
    form.kind !== 'provider-credential' ||
    form.state !== 'submitted' ||
    form.claimed ||
    form.outcome === null
  )
    fail('secret.not_found', String(formId));
  form.claimed = true;
  return { hint: form.hint, outcome: form.outcome };
}

function addCredential(input: Record<string, unknown>, ctx: MockContext) {
  const providers = ctx.state.providers;
  const connection = providers.connection(input.connectionId);
  const kind = str(input, 'kind') as CredentialKind;
  if (kind === 'cli') {
    if (input.secretFormId !== undefined) fail('provider.subscription_unsupported');
    const runtime = providerRuntime(ctx, connection);
    const {
      value: { credentialId },
      changeSeq,
    } = addLogin(ctx, { runtime, isolated: true, label: str(input, 'label') }, connection.id);
    return result(
      providers.credentialView(providers.credential(credentialId), connection),
      changeSeq,
    );
  }
  if (!BRANDS[connection.brand].credentialKinds.includes(kind))
    fail('provider.subscription_unsupported', connection.brand);
  const existing = providers.credentialsOf(connection.id);
  if (existing.length >= LIMITS.credentials) limitReached('credentials');
  const label = str(input, 'label').trim();
  if (existing.some((row) => sameName(row.label, label))) fail('provider.label_taken');
  if (kind === 'api-key' && connection.baseUrl !== null) assertKeyAllowed(connection.baseUrl);
  const secret = kind === 'api-key' ? claimForm(ctx, input.secretFormId) : null;
  const credential: MockCredential = {
    id: ctx.kernel.newId('crd') as CredentialId,
    connectionId: connection.id,
    kind,
    label,
    masked: secret?.hint ?? null,
    status: 'untested',
    lastError: null,
    lastTestedAt: null,
    latencyMs: null,
    rotateOnLimit: false,
    plan: null,
    outcome: secret?.outcome ?? 'ok',
  };
  providers.credentials.push(credential);
  if (existing.length === 0) connection.defaultCredentialId = credential.id;
  // The answer is the saved row (`untested`); then the system test after a key save runs, as the
  // real Core's background task does (L04 §4.1), and a passing test of a connection never synced
  // starts its first sync (§5.4 "on connect") and fills null chat/coding defaults (§5.8).
  const view = providers.credentialView(credential, connection);
  applyTest(credential, credential.outcome, ctx.kernel.iso());
  afterTest(providers, credential, credential.outcome, ctx.kernel.now());
  return result(view, providers.touch(connection.id));
}

function updateCredential(input: Record<string, unknown>, ctx: MockContext) {
  const providers = ctx.state.providers;
  const credential = providers.credential(input.id);
  const connection = providers.connection(credential.connectionId);
  if (typeof input.label === 'string') {
    const label = input.label.trim();
    const others = providers.credentialsOf(connection.id).filter((row) => row !== credential);
    if (others.some((row) => sameName(row.label, label))) fail('provider.label_taken');
    credential.label = label;
  }
  if (typeof input.rotateOnLimit === 'boolean') credential.rotateOnLimit = input.rotateOnLimit;
  if (input.plan !== undefined) {
    const plan = record(input.plan);
    const monthly =
      plan.monthlyUsd === undefined ? (credential.plan?.monthlyUsd ?? null) : plan.monthlyUsd;
    if (monthly !== null && (typeof monthly !== 'number' || !(monthly >= 0 && monthly <= 10_000)))
      fail('provider.plan_invalid');
    const name = typeof plan.name === 'string' ? plan.name.trim() : (credential.plan?.name ?? '');
    credential.plan = { name, monthlyUsd: monthly, nameSource: 'user' };
  }
  return result(providers.credentialView(credential, connection), providers.touch(connection.id));
}

function setDefaultCredential(input: Record<string, unknown>, ctx: MockContext) {
  const providers = ctx.state.providers;
  const connection = providers.connection(input.connectionId);
  const credential = providers.credential(input.credentialId);
  if (credential.connectionId !== connection.id) fail('provider.not_found', credential.id);
  connection.defaultCredentialId = credential.id;
  return result(providers.providerView(connection), providers.touch(connection.id));
}

function removeCredential(input: Record<string, unknown>, ctx: MockContext) {
  const providers = ctx.state.providers;
  const credential = providers.credential(input.id);
  const pinned = pinnedAgents(ctx.state, [credential.id]);
  if (pinned.length > 0 && input.force !== true)
    throw new KodaError('provider.in_use', {
      params: { agents: pinned.map((a) => a.name).join(', ') },
    });
  const unpinnedAgents = unpin(ctx.state, [credential.id]);
  drop(providers.credentials, (row) => row.id === credential.id);
  const connection = providers.connection(credential.connectionId);
  // Removing the default promotes none (§5.2): the connection asks for a default credential.
  if (connection.defaultCredentialId === credential.id) connection.defaultCredentialId = null;
  return result({ ok: true, unpinnedAgents }, providers.touch(connection.id));
}

export const providerConnectionHandlers: MockHandlers = {
  'providers.list': (_input, ctx) =>
    ctx.state.providers.connections.map((row) => ctx.state.providers.providerView(row)),
  'providers.addConnection': command('providers.addConnection', addConnection),
  'providers.updateConnection': command('providers.updateConnection', updateConnection),
  'providers.removeConnection': command('providers.removeConnection', removeConnection),
  'providers.addCredential': command('providers.addCredential', addCredential),
  'providers.updateCredential': command('providers.updateCredential', updateCredential),
  'providers.setDefaultCredential': command('providers.setDefaultCredential', setDefaultCredential),
  'providers.removeCredential': command('providers.removeCredential', removeCredential),
  'providers.refreshUsage': command('providers.refreshUsage', (input, ctx) => {
    const connection = ctx.state.providers.connection(input.connectionId);
    return result(
      connection.usage.map((window) => ({ ...window })),
      ctx.kernel.head,
    );
  }),
  'providers.discoverLocal': command('providers.discoverLocal', (_input, ctx) =>
    result(
      {
        found: ctx.state.providers.localServers.map((server) => ({
          brand: server.brand,
          baseUrl: server.baseUrl,
          models: server.slugs.length,
        })),
      },
      ctx.kernel.head,
    ),
  ),
};

/** Models a brand would list: the onboarding card's "Connected · N models" (L26 §5.9). */
export function listedCount(ctx: MockContext, brand: ProviderBrand): number {
  if (brand === 'ollama')
    return ctx.state.providers.localServers.find((row) => row.brand === brand)?.slugs.length ?? 0;
  return catalogueEntries(brand).length;
}
