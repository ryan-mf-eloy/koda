import * as z from 'zod';
import { idSchema } from '@koda/contracts/schemas/ids';
import type { WriteTx } from '../db';
import type { AgentsContext } from './context';
import { invalid, routineSchema, type Routine } from './package-format';

export const REVIEW_TTL = 3_600_000;
const retained = z.object({ agentId: idSchema('agt'), routines: z.array(routineSchema).max(20) });
type Conn = Pick<WriteTx['conn'], 'prepare'>;

/** M7 will adopt the portable definition, never a schedule, trigger binding or running state. */
export function pausedManifest(agentId: string, routines: readonly Routine[]) {
  const parsed = retained.safeParse({ agentId, routines });
  if (!parsed.success) invalid();
  return JSON.stringify({
    agentId,
    routines: parsed.data.routines.map((r) => ({ ...r, enabled: false, pausedReason: 'import' })),
  });
}

export function importedRoutines(conn: Conn, agentId: string) {
  const rows = conn
    .prepare(
      `select manifest from agent_imports where state='committed' and json_extract(manifest,'$.agentId')=?`,
    )
    .pluck()
    .all(agentId);
  return rows.flatMap((raw) => {
    const result = retained.safeParse(JSON.parse(String(raw)));
    if (!result.success) invalid();
    return result.data.routines;
  });
}

export function copyRoutines(ctx: AgentsContext, tx: WriteTx, from: string, to: string) {
  const routines = importedRoutines(tx.conn, from);
  if (!routines.length) return;
  const now = ctx.clock.now();
  tx.conn
    .prepare(
      `insert into agent_imports(id,client_id,staging_dir,manifest,review,state,created_at,expires_at)
    values(?,'','',?,'{}','committed',?,?)`,
    )
    .run(ctx.ids.next('imp'), pausedManifest(to, routines), now, now + REVIEW_TTL);
}

export function removeRoutines(tx: WriteTx, agentId: string) {
  tx.conn
    .prepare(
      `delete from agent_imports where state='committed' and json_extract(manifest,'$.agentId')=?`,
    )
    .run(agentId);
}

/** Detached databases only. Keep portable, disabled definitions for existing agents. */
export function clearAgentReviews(conn: WriteTx['conn']) {
  conn
    .prepare(
      `delete from agent_imports where state!='committed'
   or not exists(select 1 from agents a where a.id=json_extract(manifest,'$.agentId'))`,
    )
    .run();
  const keep = conn.prepare(
    `update agent_imports set client_id='',job_id=null,staging_dir='',review='{}',manifest=? where id=?`,
  );
  const drop = conn.prepare('delete from agent_imports where id=?');
  for (const row of conn.prepare('select id,manifest from agent_imports').all() as {
    id: string;
    manifest: string;
  }[]) {
    const parsed = retained.safeParse(JSON.parse(row.manifest));
    if (parsed.success && parsed.data.routines.length)
      keep.run(pausedManifest(parsed.data.agentId, parsed.data.routines), row.id);
    else drop.run(row.id);
  }
}
