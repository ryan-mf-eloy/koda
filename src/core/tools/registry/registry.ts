import * as z from 'zod';
import type {
  ToolClass,
  ToolDefinitionDetail,
  ToolDefinitionView,
} from '@koda/contracts/entities/tool';
import type { Db, EventStore, SettingsRepository } from '../../db';
import { KodaError, type Clock } from '../../kernel';
import type { ModelToolDefinition, ToolCoveredWrites, ToolRegistry } from '../ports';
import { normaliseToolName } from './definition';
import { effectiveClasses } from './effective';
import { coveredValues, declaredOf, isDeferrableRow, readRow, readRows, toView } from './rows';
import type { AnyToolSpec } from './spec';
import { syncDefinitions, type SyncResult } from './sync';

/** The tool registry (L08 §5.1, §5.8): specs in memory, rows in `tool_definitions`. */

/** §5.8 core groups: always loaded. */
export const ALWAYS_LOADED_GROUPS: ReadonlySet<string> = new Set([
  'files',
  'shell',
  'web',
  'ui',
  'memory',
  'knowledge',
  'skills',
  'artifacts',
  'tasks',
  'secrets',
  'meta',
]);
export const TOOL_SEARCH = 'tool_search';
export const MAX_LOADED_DEFERRED = 64;

export interface ExposureCtx {
  runId: string;
  sessionId: string;
  agentId: string;
  visible: readonly ToolClass[];
  tainted: boolean;
  /** The model's context window in tokens; `null` when unknown (only the threshold applies). */
  contextWindow: number | null;
}

export interface Registry extends ToolRegistry {
  register(spec: AnyToolSpec): void;
  spec(name: string): AnyToolSpec | undefined;
  specs(): readonly AnyToolSpec[];
  sync(): SyncResult;
  view(name: string): ToolDefinitionView;
  detail(name: string): ToolDefinitionDetail;
  /** Effective classes of one call (declared or dynamic ∪ override; §5.3 step 3). */
  effectiveFor(name: string, declared: readonly ToolClass[]): ToolClass[];
  enabled(name: string): boolean;
  /** Exposed definitions in context order: always-loaded, then loaded deferred tools. */
  exposed(ctx: ExposureCtx): { names: string[]; deferredActive: boolean };
  modelDefinitions(ctx: ExposureCtx): ModelToolDefinition[];
}

export interface RegistryDeps {
  db: Db;
  clock: Clock;
  events: EventStore;
  settings: SettingsRepository;
  covered: ToolCoveredWrites;
}

const DEFER_DEFAULT = 15_000;

export function createRegistry(deps: RegistryDeps): Registry {
  const specs = new Map<string, AnyToolSpec>();
  const lookup = (name: string) => {
    const found = readRow(deps.db, name);
    if (!found) deps.covered.checkMissing?.();
    return found;
  };
  const definitions = () => {
    deps.covered.checkMissing?.();
    return readRows(deps.db);
  };
  const row = (name: string) => {
    const r = lookup(name);
    if (!r) throw new KodaError('tool.not_found', { params: { name } });
    return r;
  };
  const sessionOfRun = (runId: string) =>
    z
      .object({ session_id: z.string(), agent_id: z.string() })
      .optional()
      .parse(deps.db.conn.prepare('select session_id, agent_id from runs where id = ?').get(runId));
  const loadedNames = (sessionId: string): string[] =>
    z
      .array(z.object({ tool_name: z.string() }))
      .parse(
        deps.db.conn
          .prepare(
            'select tool_name from session_tools where session_id = ? order by loaded_at, tool_name',
          )
          .all(sessionId),
      )
      .map((r) => r.tool_name);

  const registry: Registry = {
    register(raw) {
      const name = normaliseToolName(raw.name);
      if (specs.has(name)) throw new KodaError('tool.name_conflict', { params: { name } });
      specs.set(name, name === raw.name ? raw : { ...raw, name });
    },
    spec: (name) => specs.get(name),
    specs: () => [...specs.values()],
    sync: () => syncDefinitions(deps, [...specs.values()]),
    list: () =>
      definitions().map((r) => toView(r, specs.get(r.name), deps.covered, ALWAYS_LOADED_GROUPS)),
    view: (name) => toView(row(name), specs.get(name), deps.covered, ALWAYS_LOADED_GROUPS),
    detail(name) {
      const r = row(name);
      const schema = z.record(z.string(), z.unknown()).parse(JSON.parse(r.input_schema));
      return {
        ...toView(r, specs.get(name), deps.covered, ALWAYS_LOADED_GROUPS),
        inputSchema: schema,
      };
    },
    effectiveFor(name, declared) {
      const r = row(name);
      const { override } = coveredValues(r, deps.covered);
      const base = new Set([...declared, ...(specs.has(name) ? [] : declaredOf(r, undefined))]);
      return effectiveClasses({ origin: r.origin, declared: [...base], override });
    },
    enabled: (name) => {
      const r = lookup(name);
      return r !== undefined && coveredValues(r, deps.covered).enabled;
    },
    exposed(ctx) {
      const rows = definitions();
      const visible = new Set(ctx.visible);
      const isExposed = (r: (typeof rows)[number]) => {
        const spec = specs.get(r.name);
        if (r.origin === 'native' && !spec) return false;
        if (
          spec &&
          !spec.available({ sessionId: ctx.sessionId, agentId: ctx.agentId, tainted: ctx.tainted })
        )
          return false;
        if (!coveredValues(r, deps.covered).enabled) return false;
        const classes = registry.effectiveFor(r.name, declaredOf(r, spec));
        return classes.length === 0 || classes.some((c) => visible.has(c));
      };
      const exposed = rows.filter((r) => r.name !== TOOL_SEARCH && isExposed(r));
      const deferrable = exposed.filter((r) => isDeferrableRow(r, ALWAYS_LOADED_GROUPS));
      const sum = deferrable.reduce((acc, r) => acc + r.token_estimate, 0);
      const setting = deps.settings.get('tools.deferThresholdTokens');
      const threshold = typeof setting === 'number' ? setting : DEFER_DEFAULT;
      const windowCap = ctx.contextWindow === null ? Infinity : ctx.contextWindow * 0.1;
      const deferredActive = deferrable.length > 0 && (sum > threshold || sum > windowCap);
      const core = exposed
        .filter((r) => !isDeferrableRow(r, ALWAYS_LOADED_GROUPS))
        .map((r) => r.name);
      if (!deferredActive)
        return { names: [...core, ...deferrable.map((r) => r.name)], deferredActive };
      const exposedSet = new Set(deferrable.map((r) => r.name));
      const loaded = loadedNames(ctx.sessionId).filter((n) => exposedSet.has(n));
      const search = specs.has(TOOL_SEARCH) ? [TOOL_SEARCH] : [];
      return { names: [...core, ...search, ...loaded], deferredActive };
    },
    definitionsFor(runId, visible) {
      const run = sessionOfRun(runId);
      if (!run) return [];
      const { names } = registry.exposed({
        runId,
        sessionId: run.session_id,
        agentId: run.agent_id,
        visible,
        tainted: false,
        contextWindow: null,
      });
      return names.map((n) => registry.view(n));
    },
    modelDefinitions(ctx) {
      return registry.exposed(ctx).names.map((name) => {
        const r = row(name);
        const inputSchema = z.record(z.string(), z.unknown()).parse(JSON.parse(r.input_schema));
        return { name, description: r.description, inputSchema };
      });
    },
  };
  return registry;
}
