import type { ModelDefaults, Role } from '@koda/contracts/entities/model';
import { KodaError } from '../kernel';
import type { DirectoryModel, PolicyDirectory, ResolvedRole } from './ports';

/**
 * L04 §5.8 role resolution: role → `chat` → the first enabled qualifying `flagship` of the first
 * connected connection in list order; then `provider.no_model` for `chat`/`coding` and `null` for
 * `fast`/`title`. With a model P behind the call, a `fast`/`title` call follows "Boundary for
 * one-shot calls".
 */

export interface ResolveDeps {
  dir: PolicyDirectory | null;
  defaults: () => ModelDefaults;
  /** §5.9 reachability from P (with or without an agent behind the call). */
  reachable: (fromModelId: string, toModelId: string) => boolean;
}

const ONE_SHOT: ReadonlySet<Role> = new Set(['fast', 'title']);

/** M2: only the `native` runtime can make a one-shot call (L05 `oneShot` joins at M6). */
export function qualifies(model: DirectoryModel, role: Role): boolean {
  return !ONE_SHOT.has(role) || model.runtime === 'native';
}

/** The model row when it can be called now: a chat model, enabled, listed, on a connected connection. */
export function usableModel(
  dir: PolicyDirectory | null,
  modelId: string | null,
  exclude?: string,
): DirectoryModel | undefined {
  if (!dir || modelId === null) return undefined;
  const model = dir.model(modelId);
  if (!model || model.connectionId === exclude) return undefined;
  if (model.kind !== 'chat' || !model.enabled || !model.available) return undefined;
  return dir.connection(model.connectionId)?.status === 'connected' ? model : undefined;
}

/** The first enabled qualifying flagship of the first connected connection that has one. */
export function firstFlagship(
  dir: PolicyDirectory | null,
  role: Role,
  exclude?: string,
): DirectoryModel | undefined {
  for (const connection of dir?.connections() ?? []) {
    if (connection.id === exclude || connection.status !== 'connected') continue;
    const found = dir
      ?.models(connection.id)
      .find(
        (m) => m.tier === 'flagship' && qualifies(m, role) && usableModel(dir, m.id) !== undefined,
      );
    if (found) return found;
  }
  return undefined;
}

/** The §5.8 chain without a boundary; `exclude` leaves out a connection being removed. */
export function chain(deps: ResolveDeps, role: Role, exclude?: string): DirectoryModel | undefined {
  const stored = deps.defaults();
  const candidates = role === 'chat' ? [stored.chat] : [stored[role], stored.chat];
  for (const id of candidates) {
    const model = usableModel(deps.dir, id, exclude);
    if (model && qualifies(model, role)) return model;
  }
  return firstFlagship(deps.dir, role, exclude);
}

function boundary(deps: ResolveDeps, role: Role, forModelId: string): DirectoryModel | undefined {
  const stored = deps.defaults();
  // 1. An explicit `fast`/`title` model is the consent for that role (set only at the desktop).
  const explicit = usableModel(deps.dir, stored[role]);
  if (explicit && qualifies(explicit, role)) return explicit;
  // 2. The fall-through steps only when they stay reachable from P.
  for (const model of [usableModel(deps.dir, stored.chat), firstFlagship(deps.dir, role)]) {
    if (model && qualifies(model, role) && deps.reachable(forModelId, model.id)) return model;
  }
  // 3. P itself, when it qualifies.
  const own = usableModel(deps.dir, forModelId);
  return own && qualifies(own, role) ? own : undefined;
}

export function resolveRole(
  deps: ResolveDeps,
  role: Role,
  opts: { forModelId?: string } = {},
): ResolvedRole | null {
  const model =
    ONE_SHOT.has(role) && opts.forModelId !== undefined
      ? boundary(deps, role, opts.forModelId)
      : chain(deps, role);
  if (model) return { modelId: model.id, runtime: model.runtime };
  if (ONE_SHOT.has(role)) return null;
  throw new KodaError('provider.no_model');
}
