import Database from 'better-sqlite3';
import type { ToolDefinitionView } from '@koda/contracts/entities/tool';
import { toolDescription } from '../registry/dynamic';
import * as z from 'zod';
import type { Db, WriteTx } from '../../db';
import type { Clock } from '../../kernel';
import type { ToolSessionLog } from '../ports';
import { MAX_LOADED_DEFERRED, TOOL_SEARCH, type Registry } from '../registry/registry';
import { availability } from '../registry/availability';
import { GROUP_TIMEOUTS, defineTool, type ToolCtx } from '../registry/spec';

/**
 * `tool_search` (L08 §5.8, AC 16): FTS5 BM25 over `tool_definitions_fts`, loading the matches into
 * `session_tools` from the next step (`tools.loaded`). At most 64 loaded deferred tools per
 * session: the least recently used is evicted.
 */

export interface ToolSearchDeps {
  db: Db;
  clock: Clock;
  log: Pick<ToolSessionLog, 'append'>;
  registry: Registry;
}

/** Words of the query as an FTS5 OR of prefix terms (no FTS syntax reaches the engine). */
export function ftsQuery(query: string): string | null {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const unique = [...new Set(words)].slice(0, 16);
  return unique.length === 0 ? null : unique.map((w) => `"${w}"*`).join(' OR ');
}

/** Loads `names` into the session, evicting the least recently used beyond 64. */
export function loadTools(tx: WriteTx, sessionId: string, names: readonly string[], now: number) {
  const upsert = tx.conn.prepare(
    `insert into session_tools (session_id, tool_name, loaded_at, last_used_at) values (?, ?, ?, ?)
     on conflict (session_id, tool_name) do update set last_used_at = excluded.last_used_at`,
  );
  for (const name of names) upsert.run(sessionId, name, now, now);
  tx.conn
    .prepare(
      `delete from session_tools where session_id = ? and tool_name in (
         select tool_name from session_tools where session_id = ?
         order by last_used_at desc, loaded_at desc, tool_name limit -1 offset ?)`,
    )
    .run(sessionId, sessionId, MAX_LOADED_DEFERRED);
}

/** A call of a loaded deferred tool keeps it from eviction. */
export function touchLoaded(tx: WriteTx, sessionId: string, name: string, now: number) {
  tx.conn
    .prepare('update session_tools set last_used_at = ? where session_id = ? and tool_name = ?')
    .run(now, sessionId, name);
}

const Input = z
  .object({ query: z.string().min(1).max(500), limit: z.number().int().min(1).max(10).default(5) })
  .strict();

type LoadDeps = Omit<ToolSearchDeps, 'clock'>;
function publish(deps: LoadDeps, ctx: ToolCtx, names: string[]) {
  if (!names.length) return;
  deps.db.write((tx) => {
    loadTools(tx, ctx.sessionId, names, ctx.clock.now());
    deps.log.append(tx, {
      sessionId: ctx.sessionId,
      runId: ctx.runId,
      stepId: ctx.stepId,
      type: 'tools.loaded',
      payload: { runId: ctx.runId, names },
    });
  });
}

export function loadToolNames(deps: LoadDeps, ctx: ToolCtx, requested: readonly string[]) {
  const wanted = new Set(requested);
  const names = deps.registry
    .discover(availability(deps.db, ctx))
    .filter(
      (tool) =>
        tool.enabled &&
        tool.deferred &&
        (wanted.has(tool.name) ||
          (tool.origin === 'integration' && !!tool.originRef && wanted.has(tool.originRef))),
    );
  publish(
    deps,
    ctx,
    names.slice(0, MAX_LOADED_DEFERRED).map((tool) => tool.name),
  );
}

const rankedRows = z.array(z.object({ name: z.string() }));
function ranked(conn: Db['conn'], query: string) {
  return rankedRows.parse(
    conn
      .prepare(
        'select name from tool_definitions_fts where tool_definitions_fts match ? order by bm25(tool_definitions_fts),name',
      )
      .all(query),
  );
}

function matches(db: Db, views: ToolDefinitionView[], query: string | null) {
  if (query === null) return [];
  if (views.every((v) => v.origin === 'native')) return ranked(db.conn, query);
  // The global index may contain a different account's description for the same exposed name.
  const index = new Database(':memory:');
  try {
    index.exec(`CREATE VIRTUAL TABLE tool_definitions_fts USING fts5(
     name, description, tokenize='unicode61 remove_diacritics 2')`);
    const insert = index.prepare('insert into tool_definitions_fts(name,description) values (?,?)');
    index.transaction(() => {
      for (const { name, description } of views) {
        const lines = description.split('\n');
        const body = description.startsWith('<untrusted_content ')
          ? lines.slice(1, -1).join('\n')
          : description;
        insert.run(name, body);
      }
    })();
    return ranked(index, query);
  } finally {
    index.close();
  }
}

export function toolSearchTool(deps: ToolSearchDeps) {
  return defineTool<z.infer<typeof Input>, { tools: { name: string; description: string }[] }>({
    name: TOOL_SEARCH,
    group: 'meta',
    origin: 'native',
    description:
      'Search the tools that are not loaded yet (native, integration and MCP). Matching tools become callable from your next step.',
    input: Input,
    classes: [],
    taints: false,
    timeout: GROUP_TIMEOUTS.meta,
    maxResultTokens: 2_000,
    concurrency: 'serial',
    deferred: false,
    view: {
      kind: 'search',
      labelKey: 'tool.label.searched',
      activityKey: 'tool.activity.searching',
      target: (i) => i.query,
    },
    available: () => true,
    execute(input, ctx) {
      const match = ftsQuery(input.query);
      const loaded = new Set(
        z
          .array(z.object({ tool_name: z.string() }))
          .parse(
            deps.db.conn
              .prepare('select tool_name from session_tools where session_id = ?')
              .all(ctx.sessionId),
          )
          .map((r) => r.tool_name),
      );
      const views = deps.registry.discover(availability(deps.db, ctx));
      const rows = matches(deps.db, views, match);
      const available = new Map(views.map((v) => [v.name, v]));
      const tools = rows
        .flatMap(({ name }) => {
          const view = available.get(name);
          if (!view?.deferred || loaded.has(name) || name === TOOL_SEARCH) return [];
          return [{ name, description: toolDescription(view.description, true) }];
        })
        .slice(0, input.limit);
      publish(
        deps,
        ctx,
        tools.map((t) => t.name),
      );
      return Promise.resolve({ output: { tools } });
    },
  });
}
