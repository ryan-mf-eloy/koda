import type { EffortLevel } from '@koda/contracts/entities/common';
import type { ModelProfile, Role } from '@koda/contracts/entities/model';
import type { ProviderBrand } from '@koda/contracts/entities/provider';
import { roundEffort, EFFORT_LADDER } from '../../effort';
import { fail, optionalKey, record, result, str } from '../kernel';
import { LIMITS, limitReached } from '../providers-ops';
import { catalogueEntries, catalogueProfile, modelRow } from '../providers-seed';
import { defaultEffortOf, type ConnectionId, type MockModel } from '../providers-state';
import type { MockContext, MockHandlers } from './types';

/**
 * `providers.*` model queries and model policy (L04 §3, §5.6, §5.8, §5.9) on the mock Core.
 */

const ROLES: readonly Role[] = ['chat', 'coding', 'fast', 'title'];

const command =
  (path: string, run: (input: Record<string, unknown>, ctx: MockContext) => unknown) =>
  (input: Record<string, unknown>, ctx: MockContext) =>
    ctx.kernel.once(optionalKey(input), path, () => run(input, ctx));

function effort(value: unknown): EffortLevel {
  if (typeof value !== 'string' || !EFFORT_LADDER.includes(value as EffortLevel))
    fail('rpc.invalid_input', 'effort');
  return value as EffortLevel;
}

/** `model.unavailable` (L04 §6): not available, or its connection is not connected. */
function usable(ctx: MockContext, modelId: unknown): MockModel {
  const providers = ctx.state.providers;
  const row = providers.models.find((candidate) => candidate.id === modelId);
  if (!row || !row.available) fail('model.unavailable', String(modelId));
  const connection = providers.connections.find((candidate) => candidate.id === row.connectionId);
  if (!connection || providers.status(connection) !== 'connected')
    fail('model.unavailable', String(modelId));
  return row;
}

/** The ascending-ladder and default-effort rules of §2.6 (`provider.override_invalid`). */
function validProfile(profile: ModelProfile): boolean {
  const ascending = profile.efforts.every(
    (level, index) =>
      index === 0 ||
      EFFORT_LADDER.indexOf(profile.efforts[index - 1] ?? level) < EFFORT_LADDER.indexOf(level),
  );
  const consistent =
    profile.efforts.length === 0
      ? profile.defaultEffort === null
      : profile.defaultEffort !== null && profile.efforts.includes(profile.defaultEffort);
  return ascending && consistent;
}

function profileOf(ctx: MockContext, row: MockModel) {
  const override = row.catalogueKey
    ? ctx.state.providers.overrides.get(row.catalogueKey)
    : undefined;
  const profile: ModelProfile = { ...row.profile, ...override };
  const base = row.profileSource === 'local-server' ? 'local-server' : 'bundled';
  const sources = Object.fromEntries(
    Object.keys(profile).map((field) => [field, override && field in override ? 'user' : base]),
  );
  return { ...profile, price: row.price, sources };
}

function setModelOverride(input: Record<string, unknown>, ctx: MockContext) {
  const providers = ctx.state.providers;
  const key = str(input, 'catalogueKey');
  const rows = providers.models.filter((row) => row.catalogueKey === key);
  const patch = record(input.patch) as Partial<ModelProfile>;
  const empty = Object.keys(patch).length === 0;
  // Like the real Core, an override may name a catalogue key no connection lists yet (§2.4).
  const base = rows[0]?.profile ?? catalogueProfile(key);
  const merged: ModelProfile = { ...base, ...(empty ? {} : patch) };
  if (patch.efforts && patch.defaultEffort === undefined)
    merged.defaultEffort = defaultEffortOf(merged.efforts);
  if (!validProfile(merged)) fail('provider.override_invalid', key);
  if (empty) providers.overrides.delete(key);
  else providers.overrides.set(key, { ...patch, defaultEffort: merged.defaultEffort });
  for (const row of rows) {
    row.profile = { ...row.profile, ...providers.overrides.get(key) };
    row.profileSource = empty ? 'catalogue' : 'override';
  }
  return result(merged, providers.touch());
}

function setPriceOverride(input: Record<string, unknown>, ctx: MockContext) {
  const providers = ctx.state.providers;
  const key = str(input, 'catalogueKey');
  const rule = record(input.rule) as unknown as NonNullable<MockModel['price']>;
  const version = (providers.priceVersions.get(key) ?? 1) + 1;
  providers.priceVersions.set(key, version);
  for (const row of providers.models) if (row.catalogueKey === key) row.price = rule;
  return result({ id: ctx.kernel.newId('prr'), version }, providers.touch());
}

export const providerModelHandlers: MockHandlers = {
  'providers.models': (input, ctx) => {
    const providers = ctx.state.providers;
    const kind = typeof input.kind === 'string' ? input.kind : 'chat';
    return providers.models
      .filter((row) => row.profile.kind === kind)
      .filter((row) => input.connectionId === undefined || row.connectionId === input.connectionId)
      .filter((row) => input.enabledOnly !== true || row.enabled)
      .map((row) => providers.modelView(row));
  },
  'providers.catalogue': (input, ctx) => {
    const providers = ctx.state.providers;
    const brand = str(input, 'brand') as ProviderBrand;
    const connection = providers.connections.find((row) => row.brand === brand && !row.removable);
    if (!connection) return [];
    return catalogueEntries(brand).map((model) =>
      providers.modelView(modelRow(connection.id as ConnectionId, brand, model, false)),
    );
  },
  'providers.profile': (input, ctx) => profileOf(ctx, ctx.state.providers.model(input.modelId)),
  'providers.resolveEffort': (input, ctx) => {
    const saved = effort(input.effort);
    const row = ctx.state.providers.models.find((candidate) => candidate.id === input.modelId);
    // L04 §3: no errors; a model without a row has no known control, like one without levels.
    if (!row) return { effective: null, adjusted: false };
    const effective = roundEffort(saved, row.profile.efforts);
    return { effective, adjusted: effective !== null && effective !== saved };
  },
  'providers.defaults': (_input, ctx) => ctx.state.providers.defaults,
  'providers.modelUsage': (input, ctx) => {
    const providers = ctx.state.providers;
    const row = providers.model(input.modelId);
    const agents = ctx.state.agents
      .filter((agent) => agent.state !== 'archived')
      .flatMap((agent) => [
        ...(agent.modelId === row.id
          ? [{ id: agent.id, name: agent.name, as: 'primary' as const }]
          : []),
        ...(agent.fallbackModelId === row.id
          ? [{ id: agent.id, name: agent.name, as: 'fallback' as const }]
          : []),
      ]);
    return { agents, defaults: providers.rolesOf(row.id) };
  },
  'providers.setModelEnabled': command('providers.setModelEnabled', (input, ctx) => {
    const providers = ctx.state.providers;
    const row = providers.model(input.modelId);
    const enabled = input.enabled === true;
    if (enabled && !row.enabled) {
      const count = providers.modelsOf(row.connectionId).filter((m) => m.enabled).length;
      if (count >= LIMITS.enabledModels) limitReached('enabledModels');
    }
    if (row.enabled === enabled) return result(providers.modelView(row), ctx.kernel.head);
    row.enabled = enabled;
    return result(providers.modelView(row), providers.touch(row.connectionId));
  }),
  'providers.setDefault': command('providers.setDefault', (input, ctx) => {
    const providers = ctx.state.providers;
    const role = str(input, 'role') as Role;
    if (!ROLES.includes(role)) fail('rpc.invalid_input', 'role');
    const modelId = input.modelId === null ? null : usable(ctx, input.modelId).id;
    if (modelId === null && (role === 'chat' || role === 'coding'))
      fail('rpc.invalid_input', 'only fast and title can be cleared');
    if (providers.defaults[role] === modelId) return result(providers.defaults, ctx.kernel.head);
    providers.defaults = { ...providers.defaults, [role]: modelId };
    return result(providers.defaults, providers.touch());
  }),
  'providers.setFallback': command('providers.setFallback', (input, ctx) => {
    const providers = ctx.state.providers;
    const modelId = input.modelId === null ? null : usable(ctx, input.modelId).id;
    const allowCrossing =
      typeof input.allowCrossing === 'boolean'
        ? input.allowCrossing
        : providers.defaults.fallback.allowCrossing;
    providers.defaults = {
      ...providers.defaults,
      fallback: { modelId, enabled: input.enabled === true, allowCrossing },
    };
    return result(providers.defaults, providers.touch());
  }),
  'providers.setDefaultEffort': command('providers.setDefaultEffort', (input, ctx) => {
    const providers = ctx.state.providers;
    providers.defaults = { ...providers.defaults, effort: effort(input.effort) };
    return result(providers.defaults, providers.touch());
  }),
  'providers.setModelOverride': command('providers.setModelOverride', setModelOverride),
  'providers.setPriceOverride': command('providers.setPriceOverride', setPriceOverride),
  'providers.refreshCatalogue': command('providers.refreshCatalogue', (_input, ctx) =>
    // The mock's catalogue is its fixture: a refresh finds nothing new.
    result({ changedModels: 0, newPriceVersions: 0 }, ctx.kernel.head),
  ),
};
