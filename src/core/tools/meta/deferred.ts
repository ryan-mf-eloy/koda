import * as z from 'zod';
import { TOOL_CLASSES } from '@koda/contracts/entities/tool';
import type { Db } from '../../db';
import type { Registry } from '../registry/registry';

/**
 * `tools.forSession` (L08 §3.1, §5.8): the deferred tools loaded into a session and
 * `ContextUsage.deferred` — count and token sum of exposed deferred definitions not loaded yet, per
 * category (`tools` native, `integrations` MCP and integration).
 */

export interface SessionTools {
  loaded: string[];
  deferred: { id: 'tools' | 'integrations'; tokens: number; count: number }[];
}

export function sessionTools(
  deps: { db: Db; registry: Registry },
  session: { sessionId: string; agentId: string },
): SessionTools {
  const loaded = z
    .array(z.object({ tool_name: z.string() }))
    .parse(
      deps.db.conn
        .prepare(
          'select tool_name from session_tools where session_id = ? order by loaded_at, tool_name',
        )
        .all(session.sessionId),
    )
    .map((r) => r.tool_name);
  const exposed = deps.registry.exposed({
    runId: '',
    sessionId: session.sessionId,
    agentId: session.agentId,
    visible: TOOL_CLASSES,
    tainted: false,
    contextWindow: null,
  });
  if (!exposed.deferredActive) return { loaded, deferred: [] };
  const visible = new Set(exposed.names);
  const sums = { tools: { tokens: 0, count: 0 }, integrations: { tokens: 0, count: 0 } };
  for (const view of deps.registry.list()) {
    if (!view.deferred || !view.enabled || visible.has(view.name)) continue;
    const bucket = view.origin === 'native' ? sums.tools : sums.integrations;
    bucket.tokens += view.tokenEstimate;
    bucket.count += 1;
  }
  return {
    loaded,
    deferred: (['tools', 'integrations'] as const)
      .filter((id) => sums[id].count > 0)
      .map((id) => ({ id, ...sums[id] })),
  };
}
