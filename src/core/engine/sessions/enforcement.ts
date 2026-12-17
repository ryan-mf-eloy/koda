import * as z from 'zod';
import { RuntimeAckRowsSchema } from '@koda/contracts/entities/runtime-access';
import { ENFORCEMENT_ROWS } from '@koda/contracts/entities/runtime';

const active = "select id from sessions where conversation_id=conversations.id and status='active'";
export function markerColumn(scope: 'session' | 'conversation') {
  const id = scope === 'session' ? 's.id' : '(' + active + ')';
  return `(select json_group_array(r.unenforced_json) from runtime_sessions r
   where r.session_id=${id} and r.permission_mode='full-access' and r.runtime!='native') as uncovered_rows`;
}
const lists = z.array(z.string());
export function uncoveredKeys(text: string) {
  if (text === '[]') return [];
  const rows = lists
    .parse(JSON.parse(text))
    .flatMap((item) => RuntimeAckRowsSchema.parse(JSON.parse(item)));
  const keys = new Set(rows.map((row) => row.key));
  return ENFORCEMENT_ROWS.filter((key) => keys.has(key));
}
