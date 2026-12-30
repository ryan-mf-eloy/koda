import { expect } from 'vitest';
import { tableForm } from '../../../../test/fixtures/agent-validation-table';
import { createInProcessClient } from '../testing';

import { twoCores, type HostCoreOptions } from './m10-two-cores-fixture';

/**
 * A desktop that works with an agent on a host with a Core of its own (L24b §4.5): both Cores are
 * real, each with its clock, and the model of the host is the fake one.
 */

export interface LogRow {
  seq: number;
  type: string;
  payload: string;
}
interface Options {
  /** How the Core of the host is made. */
  host?: HostCoreOptions;
  /** Before anything of the host is there. */
  offline?: boolean;
  /** The agent may write files without a question. */
  writes?: boolean;
}
interface RunRow {
  status: string;
  hold_reason: string | null;
  error_code: string | null;
}

/** Less than the time of a test, so that what did not happen has a name. */
const PATIENCE = { timeout: process.env['CI'] ? 15_000 : 8_000 };

export const said = (text: string, more: object = {}) => ({
  stream: [{ text }],
  finish: 'stop',
  usage: { input: 9, output: 3 },
  ...more,
});

export const mirrorPair = (start: Parameters<typeof twoCores>[0]) => {
  const pair = twoCores(start);
  return async ({ host, offline, writes }: Options = {}) => {
    const p: Awaited<ReturnType<typeof pair>> = await pair({
      host: () => ({
        ...host,
        ports: { ...host?.ports, network: { testProviderBase: p.t.server.url } },
      }),
    });
    const { t } = p;
    const { providers, agents, conversations, sessions } = t.client;
    const connection = await providers.addConnection({
      ...{ kind: 'catalog', brand: 'anthropic', name: 'Cloud' },
    });
    const connectionId = connection.value.id;
    const secretFormId = await t.providerForm();
    const key = await providers.addCredential({
      ...{ connectionId, secretFormId, kind: 'api-key', label: 'Key' },
    });
    expect((await providers.test({ credentialId: key.value.id })).value.ok).toBe(true);
    await providers.syncModels({ connectionId });
    const [model] = await providers.models({ connectionId, kind: 'chat' });
    await providers.setModelEnabled({ modelId: model!.id, enabled: true });
    const modelId = model!.id;
    // The list of the fake vendor says nothing about its size.
    t.db
      .prepare("update models set profile_json = json_set(profile_json, '$.contextWindow', 131072)")
      .run();
    const permissions = {
      ...{ mode: writes ? 'auto-edit' : 'ask', audience: 'only-me' },
      ...{ canSendMessages: false, canSpendMoney: false, canDeleteFiles: false, canPublish: false },
    };
    const form = tableForm(connectionId, { modelId, name: 'Rune', permissions });
    const agent = (await agents.create({ form })).value;

    /** The clocks of both computers go on while the test waits. */
    const until = <T>(ask: () => T) =>
      expect.poll(() => {
        t.clock.advance(10);
        if (p.starts().length) p.host.clock.advance(10);
        return ask();
      }, PATIENCE);
    const connected = async () => {
      await p.trust();
      await p.reaches('linked');
      await p.cores().current(p.id)!.ready;
    };
    const talk = async (title = 'On the host') =>
      (
        await conversations.create({
          ...{ kind: 'session', title, agentIds: [agent.id], hostId: p.id },
        })
      ).value.id;
    const run = (id: string) =>
      t.db.prepare('select status, hold_reason, error_code from runs where id = ?').get(id) as
        RunRow | undefined;
    const mirror = (conversationId: string) =>
      t.db
        .prepare(
          `select id, sync_state, mirror_of, last_seq, status from sessions
            where conversation_id = ? order by rowid desc limit 1`,
        )
        .get(conversationId) as {
        id: string;
        sync_state: string | null;
        mirror_of: string | null;
        last_seq: number;
        status: string;
      };
    /** The numbers of a page follow the log. Its times are the ones of the host too. */
    const logOf = (db: typeof t.db, sessionId: string | null) =>
      db
        .prepare('select seq, type, payload from session_events where session_id = ? order by seq')
        .all(sessionId) as LogRow[];
    if (!offline) await connected();
    return {
      ...{ p, t, connectionId, modelId, agentId: agent.id, until, connected, talk, run, mirror },
      /** The link is gone, and stays that way until `back`. */
      async away() {
        p.server.link.cut({ refuse: true });
        await until(() => p.cores().current(p.id)).toBeUndefined();
      },
      async back() {
        p.server.link.restore();
        await t.client.hosts.connect({ id: p.id });
        await until(() => p.link().state).toBe('linked');
        await p.cores().current(p.id)!.ready;
      },
      hostRun: (runId: string) =>
        t.db
          .prepare(
            `select state, pending_control, input_json, bundle_sha256
               from host_runs where run_id = ?`,
          )
          .get(runId) as Record<string, unknown> | undefined,
      hostRunsOf: (runId: string) =>
        p.host.core.db.conn.prepare('select id, status from runs where id = ?').all(runId),
      /** Every call that reached the host, in their order. */
      linkCalls: () =>
        p.host.sink.records.flatMap(({ msg, procedure }) =>
          msg === 'link call' ? [String(procedure)] : [],
        ),
      /** The newest Core of the host. */
      get host() {
        return p.host.core.db.conn;
      },
      async send(conversationId: string, text: string, uploadIds: string[] = []) {
        const sent = await sessions.send({ conversationId, text, uploadIds, delivery: 'queue' });
        return sent.value;
      },
      /** One question and its answer, from the first word to the last. */
      async ask(conversationId: string, text: string, uploadIds: string[] = []) {
        const { runId, messageId } = await this.send(conversationId, text, uploadIds);
        await until(() => run(runId)).toMatchObject({ status: 'completed' });
        await until(() => mirror(conversationId).sync_state).toBe('live');
        return messageId;
      },
      load: (turns: object[]) =>
        createInProcessClient(p.host.core).test.fakeModel.load({
          connectionId,
          script: { turns },
        }),
      calls: async () =>
        (await createInProcessClient(p.host.core).test.fakeModel.calls({ connectionId })).calls,
      /** What the desktop and the host have of a session, side by side. */
      logs(conversationId: string) {
        const { id, mirror_of } = mirror(conversationId);
        return { here: logOf(t.db, id), there: logOf(p.host.core.db.conn, mirror_of) };
      },
      said: async (conversationId: string) =>
        (await t.client.messages.list({ conversationId, limit: 50 })).items.map((message) => ({
          id: message.id,
          author: message.author.kind,
          branch: message.branch,
          ...(message.pending ? { pending: message.pending.state } : {}),
          text: message.blocks
            .flatMap((block) => (block.type === 'text' ? [block.markdown] : []))
            .join(''),
          status: message.status,
        })),
    };
  };
};
