import { loadedNames } from '../registry/layout';
import { availability } from '../registry/availability';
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
  const ctx = availability(deps.db, {
    agentId: session.agentId,
    sessionId: session.sessionId,
    runId: '',
  });
  const views = deps.registry.discover(ctx);
  const current = new Set(views.filter((v) => v.deferred).map((v) => v.name));
  const loaded = loadedNames(deps.db, session.sessionId).filter((name) => current.has(name));
  const exposed = deps.registry.exposed({
    runId: '',
    sessionId: session.sessionId,
    agentId: session.agentId,
    visible: TOOL_CLASSES,
    tainted: ctx.tainted,
    contextWindow: null,
  });
  if (!exposed.deferredActive) return { loaded, deferred: [] };
  const visible = new Set(exposed.names);
  const sums = { tools: { tokens: 0, count: 0 }, integrations: { tokens: 0, count: 0 } };
  for (const view of views) {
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
