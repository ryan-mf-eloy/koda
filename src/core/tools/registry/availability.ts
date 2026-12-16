import type { Db } from '../../db';
import type { ToolCallRequest } from '../ports';

export function availability(
  db: Db,
  call: Pick<ToolCallRequest, 'agentId' | 'sessionId' | 'runId'>,
) {
  return {
    agentId: call.agentId,
    sessionId: call.sessionId,
    runId: call.runId,
    tainted:
      db.conn
        .prepare('select state from session_taint where session_id=?')
        .pluck()
        .get(call.sessionId) === 'tainted',
  };
}
