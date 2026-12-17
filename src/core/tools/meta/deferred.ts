import { layout, loadedNames } from '../registry/layout';
import { availability } from '../registry/availability';
import type { Db, SettingsRepository } from '../../db';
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
  deps: { db: Db; settings: SettingsRepository; registry: Registry },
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
  const { pending } = layout(deps, views, session.sessionId, null, loaded);
  const sums = { tools: { tokens: 0, count: 0 }, integrations: { tokens: 0, count: 0 } };
  for (const view of pending) {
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
