import { idSchema } from '@koda/contracts/schemas/ids';
import type { Principal } from '@koda/contracts/principal';
import { publishEvent, type WriteTx } from '../db';
import { KodaError } from '../kernel';
import { notify, read, requireAgent, type Context } from './records';

export function setEnabled(
  ctx: Context,
  tx: WriteTx,
  agentId: string,
  id: string,
  enabled: boolean,
  principal: Principal,
  source: 'standalone' | 'agent' = 'standalone',
) {
  requireAgent(ctx, agentId);
  const row = read(ctx, id);
  if (row.agentId) throw new KodaError('skill.not_library');
  const sql = enabled
    ? 'delete from agent_disabled_skills where agent_id=? and skill_id=?'
    : 'insert or ignore into agent_disabled_skills(agent_id,skill_id) values(?,?)';
  if (tx.conn.prepare(sql).run(agentId, id).changes) {
    publishEvent(ctx, tx, 'skill.enabled_changed', principal, {
      skillId: id,
      agentId: idSchema('agt').parse(agentId),
    });
    // An agent form owns its revision, even when it changes several choices.
    if (source === 'standalone') ctx.reviseDisabledSkills(tx, [agentId]);
    notify(ctx, tx, id);
  }
}
export function reviseDisabledAgents(ctx: Context, tx: WriteTx, skillId: string) {
  const ids = tx.conn
    .prepare('SELECT agent_id FROM agent_disabled_skills WHERE skill_id=?')
    .pluck()
    .all(skillId) as string[];
  if (ids.length) ctx.reviseDisabledSkills(tx, ids);
}

export function disabledSkills(ctx: Context, id: string) {
  return ctx.db.conn
    .prepare(
      `select s.name from skills s join agent_disabled_skills d on s.id=d.skill_id
   where d.agent_id=? and s.state='active' order by s.name`,
    )
    .pluck()
    .all(id) as string[];
}

export function librarySkills(ctx: Context) {
  return ctx.db.conn
    .prepare(`select id,name from skills where state='active' and scope<>'agent'`)
    .all() as { id: string; name: string }[];
}

export function setDisabled(ctx: Context, tx: WriteTx, id: string, names: readonly string[]) {
  requireAgent(ctx, id);
  const library = librarySkills(ctx);
  const requested = new Set(names);
  const disabled = new Set(disabledSkills(ctx, id));
  for (const row of library) {
    const off = requested.delete(row.name);
    if (off !== disabled.has(row.name)) setEnabled(ctx, tx, id, row.id, !off, 'system', 'agent');
  }
  if (requested.size) throw new KodaError('skill.not_library');
}
