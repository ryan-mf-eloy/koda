import { modelNotice } from '../runner/model-notice';
import type { RunFacts } from '../runner/model-step';
import type { EngineCtx } from '../runs/context';
import type { CliTarget } from './ports';

/** Says once in a session why its CLI has no tools of Koda on this host (L05 §5.14.2). */
export function bridgeNotice(
  ctx: EngineCtx,
  run: RunFacts,
  { unbridged, runtime }: Pick<CliTarget, 'unbridged' | 'runtime'>,
): void {
  if (!unbridged) return;
  const key = unbridged.replace('runtime.', 'run.notice.');
  const said = ctx.db.conn
    .prepare("select 1 from messages where session_id = ? and json_extract(notice, '$.key') = ?")
    .get(run.sessionId, key);
  if (!said) ctx.db.write((tx) => modelNotice(ctx, tx, run, key, { runtime }));
}
