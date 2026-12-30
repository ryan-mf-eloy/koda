import { expect } from 'vitest';
import { tableForm } from '../../../../test/fixtures/agent-validation-table';
import { createInProcessClient } from '../testing';
import { POLL } from './m4-fixture';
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
}
interface RunRow {
  status: string;
  hold_reason: string | null;
  error_code: string | null;
}

export const said = (text: string, more: object = {}) => ({
  stream: [{ text }],
  finish: 'stop',
  usage: { input: 9, output: 3 },
  ...more,
});

export const mirrorPair = (start: Parameters<typeof twoCores>[0]) => {
  const pair = twoCores(start);
  return async ({ host, offline }: Options = {}) => {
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
    const form = tableForm(connectionId, { modelId, name: 'Rune' });
    const agent = (await agents.create({ form })).value;

    /** The clocks of both computers go on while the test waits. */
    const until = <T>(ask: () => T) =>
      expect.poll(() => {
        t.clock.advance(10);
        if (p.starts().length) p.host.clock.advance(10);
        return ask();
      }, POLL);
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
    const logOf = (db: typeof t.db, sessionId: string | null) =>
      db
        .prepare('select seq, type, payload from session_events where session_id = ? order by seq')
        .all(sessionId) as LogRow[];
    if (!offline) await connected();
    return {
      ...{ p, t, connectionId, modelId, agentId: agent.id, until, connected, talk, run, mirror },
      /** The newest Core of the host. */
      get host() {
        return p.host.core.db.conn;
      },
      send: async (conversationId: string, text: string) =>
        (await sessions.send({ conversationId, text, uploadIds: [], delivery: 'queue' })).value,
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
          author: message.author.kind,
          text: message.blocks
            .flatMap((block) => (block.type === 'text' ? [block.markdown] : []))
            .join(''),
          status: message.status,
        })),
    };
  };
};
