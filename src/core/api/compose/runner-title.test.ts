import { afterEach, describe, expect, it } from 'vitest';
import type { NativeRuntime } from '../../runtimes';
import { migratedTestDb, type MigratedTestDb } from '../../db/testing';
import { titlesOf } from './runner-title';
import type { Kernel } from './types';

/** The conversation title call (L04 §5.8 `title`, L21 §5.1 attribution; adv-m3 renderer #18). */

let t: MigratedTestDb | undefined;
afterEach(() => t?.close());

describe('title role call', () => {
  it('is attributed to the conversation, the agent, the run and its root (agent-day and run spend)', async () => {
    t = migratedTestDb();
    const agentId = 'agt_00000000000000000000000001';
    const conversationId = 'cnv_00000000000000000000000001';
    const runId = 'run_00000000000000000000000002';
    const rootRunId = 'run_00000000000000000000000001';
    const conn = t.db.conn;
    conn.pragma('foreign_keys = OFF');
    conn
      .prepare(
        `insert into agents (id, name, name_key, role, mascot_seed, mascot_shape, mascot_hue,
           output_dir, sort_key, created_at, updated_at)
         values (?, 'Rune', 'rune', 'Writer', 's', 'bean', 'fog', '/out', 1, 0, 0)`,
      )
      .run(agentId);
    conn
      .prepare(
        `insert into conversations (id, kind, title, title_source, lead_agent_id, created_at,
           updated_at) values (?, 'channel', 'Rune', 'derived', ?, 0, 0)`,
      )
      .run(conversationId, agentId);
    conn
      .prepare(
        `insert into messages (id, conversation_id, session_id, ord, author_kind, status, blocks,
           text, first_seq, last_seq, created_at, updated_at)
         values ('msg_1', ?, 'ses_1', 1, 'user', 'complete', '[]', 'Plan the launch', 1, 1, 0, 0)`,
      )
      .run(conversationId);
    conn
      .prepare(
        `insert into runs (id, session_id, conversation_id, agent_id, status, trigger,
           initiating_principal, queue_ord, runtime, model_id, provider_connection_id, effort,
           permission_mode, root_run_id, input_message_id, queued_at, updated_at)
         values (?, 'ses_1', ?, ?, 'completed', 'user', 'local-desktop', 1, 'native', 'prv_1:m',
           'prv_1', 'medium', 'ask', ?, 'msg_1', 0, 0)`,
      )
      .run(runId, conversationId, agentId, rootRunId);
    const calls: Parameters<NativeRuntime['oneShot']>[0][] = [];
    const titles = titlesOf({ db: t.db, clock: t.clock, feed: t.feed } as unknown as Kernel, {
      runtime: {
        oneShot: (input) => {
          calls.push(input);
          return Promise.resolve({ text: 'Launch plan', usage: null });
        },
      },
      policy: { resolveRole: () => ({ runtime: 'native', modelId: 'prv_1:small' }) as never },
      killSwitch: { isEngaged: () => false },
    });
    await titles.afterFirstReply(runId);
    expect(calls[0]?.attribution).toEqual({
      conversationId,
      runId,
      rootRunId,
      agentId,
    });
  });
});
