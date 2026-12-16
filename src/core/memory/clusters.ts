import { setImmediate as yieldTurn } from 'node:timers/promises';
import { fold, type Row } from './rows';
import type { MemoryDeps } from './ports';
import { table, type Connection } from './vector-tables';

export const eligible =
  "scope='agent' AND status='active' AND pinned=0 AND source='agent' AND tainted=0";
function nearest(conn: Connection, spaceId: string, agentId: string) {
  const name = table('memory', spaceId);
  const q = conn.prepare(`SELECT embedding FROM ${name} WHERE rowid=? AND agent_key=?`).pluck();
  const match = conn.prepare(`SELECT rowid seq,distance FROM ${name} WHERE embedding MATCH ? AND k=8
 AND agent_key=? AND rowid IN (SELECT value FROM json_each(?)) ORDER BY distance`);
  return (first: Row, others: Row[]) => {
    const vector = q.get(first.seq, agentId);
    if (!vector) return [];
    const hits = match.all(vector, agentId, JSON.stringify(others.map((r) => r.seq))) as {
      seq: number;
      distance: number;
    }[];
    const ids = new Set(hits.filter((h) => h.distance <= 0.15).map((h) => h.seq));
    return others.filter((r) => ids.has(r.seq));
  };
}

export async function clusters(d: MemoryDeps, agentId: string, signal: AbortSignal) {
  const rows = d.db.conn
    .prepare(
      `SELECT * FROM memories WHERE agent_id=? AND ${eligible} ORDER BY updated_at DESC,seq DESC`,
    )
    .all(agentId) as Row[];
  const last = d.meta.get('memory.consolidated.' + agentId);
  if (rows.filter((r) => typeof last !== 'number' || r.updated_at > last).length < 50) return [];
  const { active } = await d.embeddings.service.embeddingStatus(
    {},
    { principal: 'system', clientId: 'memory' },
  );
  const matches = active
    ? nearest(d.db.conn, active.id, agentId)
    : (first: Row, others: Row[]) => others.filter((r) => fold(r.title) === fold(first.title));
  const remaining = new Set(rows);
  const groups: Row[][] = [];
  let i = 0;
  for (const row of remaining) {
    if (++i % 32 === 0) await yieldTurn();
    if (signal.aborted) break;
    remaining.delete(row);
    const candidates = matches(row, [...remaining]).slice(0, 7);
    if (candidates.length === 0) continue;
    candidates.forEach((r) => remaining.delete(r));
    groups.push([row, ...candidates]);
    if (groups.length >= 20) break;
  }
  return groups;
}
