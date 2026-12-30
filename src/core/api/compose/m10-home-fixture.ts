import { createTestIdGenerator, FakeClock } from '../../kernel';
import type { HomeClient } from '../../host-side/home';
import { hostHomeOf } from '../compose';
import type { mirrorPair } from './m10-mirror-fixture';

/** What the runs of a host ask of their desktop, seen from both Cores (L24b §5.19). */

export type Pair = Awaited<ReturnType<ReturnType<typeof mirrorPair>>>;

const ids = createTestIdGenerator(new FakeClock());
export const newId = (kind: Parameters<typeof ids.next>[0]) => ids.next(kind);
/** The places in the backlog that the desktop has answered. */
export const seq = (home: ReturnType<typeof homeOf>) => home.kept().map((row) => row.seq);

/** One step of a model that calls tools. */
export const calls = (...asked: [name: string, args: object][]): object => ({
  stream: asked.map(([name, args]) => ({ toolCall: { name, args } })),
  usage: { input: 9, output: 3 },
});

export function homeOf(h: Pair) {
  const one = <T>(sql: string, ...of: unknown[]) => h.t.db.prepare(sql).get(...of) as T;
  const all = <T>(sql: string, ...of: unknown[]) => h.t.db.prepare(sql).all(...of) as T[];
  return {
    ...{ one, all },
    onHost: <T>(sql: string, ...of: unknown[]) => h.host.prepare(sql).all(...of) as T[],
    /** The host as it wants to be: every call of `home.*`, with whatever it likes to say. */
    get raw(): HomeClient {
      const home = hostHomeOf(h.p.host.core)?.home.desktop();
      if (!home) throw new Error('no link');
      return home;
    },
    /** What each tool of a run gave to its model, in their order. */
    results: (runId: string) =>
      (
        h.host
          .prepare(
            `select t.tool_name as tool, t.status, t.error_code as code, s.text, t.step_id as callId
               from tool_calls t left join context_sent_results s on s.step_id = t.step_id
              where t.run_id = ? order by t.rowid`,
          )
          .all(runId) as {
          tool: string;
          status: string;
          code: string | null;
          text: string | null;
          callId: string;
        }[]
      ).map((row) => ({ ...row, text: row.text ?? '' })),
    waiting: () =>
      h.host
        .prepare(
          'select call_id, seq, service, state, taint_state, result_json from deferred_home_calls order by seq',
        )
        .all() as {
        call_id: string;
        seq: number;
        service: string;
        state: string;
        taint_state: string;
        result_json: string | null;
      }[],
    kept: () =>
      all<{ call_id: string; service: string; outcome: string; seq: number | null }>(
        'select call_id, service, outcome, seq from host_home_calls order by at, rowid',
      ),
    denied: () =>
      all<{ payload: string }>("select payload from events where name = 'host.home_denied'").map(
        ({ payload }) => JSON.parse(payload) as Record<string, unknown>,
      ),
    memories: () =>
      all<{ title: string; agent_id: string | null; scope: string; status: string }>(
        'select title, agent_id, scope, status from memories order by seq',
      ),
    approvals: () =>
      all<{ id: string; kind: string; state: string; run_id: string | null }>(
        'select id, kind, state, run_id from approvals order by requested_at, rowid',
      ),
    hostStatus: (runId: string) =>
      (h.host.prepare('select status from runs where id = ?').get(runId) as { status: string })
        ?.status,
    /** The script is loaded. The host works on this from now on. */
    async starts(text = 'Work', at?: string) {
      const conversationId = at ?? (await h.talk());
      const { runId } = await h.send(conversationId, text);
      await h.until(() => h.run(runId)?.status).toBe('running');
      return { conversationId, runId };
    },
  };
}
