import { expect, vi } from 'vitest';
import { tableForm } from '../../../../test/fixtures/agent-validation-table';
import { createInProcessClient } from '../testing';
import type { DesktopOptions } from './m4-fixture';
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
type PairOptions = NonNullable<Parameters<ReturnType<typeof twoCores>>[0]>;
interface Options {
  /** What the world of the desktop has. */
  desktop?: DesktopOptions;
  /** How the Core of the host is made, for each version that runs there. */
  host?: HostCoreOptions | ((version: string) => HostCoreOptions);
  /** The version that is there already. Null: Koda never was on this host. */
  installed?: string | null;
  /** Before anything of the host is there. */
  offline?: boolean;
  /** What the SSH server of the host allows. */
  server?: PairOptions['server'];
  /** The agent may write files without a question. */
  writes?: boolean;
  /** The agent may send messages, and asks first. */
  sends?: boolean;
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
  return async ({ desktop, host, installed, offline, server, writes, sends }: Options = {}) => {
    const p: Awaited<ReturnType<typeof pair>> = await pair({
      ...desktop,
      ...(installed === undefined ? {} : { installed }),
      ...(server ? { server } : {}),
      host: (_home, version) => {
        const there = typeof host === 'function' ? host(version) : host;
        return {
          ...there,
          ports: { ...there?.ports, network: { testProviderBase: p.t.server.url } },
        };
      },
    });
    const { t } = p;
    const { providers, agents, conversations } = t.client;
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
      ...{
        canSendMessages: sends === true,
        canSpendMoney: false,
        canDeleteFiles: false,
        canPublish: false,
      },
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
    const folders = t.db
      .prepare("select capabilities ->> '$.folders.home' is not null from hosts where id = ?")
      .pluck();
    const probed = () => folders.get(p.id);
    const connected = async () => {
      await p.trust();
      await p.reaches('linked');
      await p.cores().current(p.id)!.ready;
      // The rules for a run on the host name its folders, which the first probe finds.
      await until(probed).toBe(1);
    };
    const talk = async (title = 'On the host', agentId = agent.id) =>
      (
        await conversations.create({
          ...{ kind: 'session', title, agentIds: [agentId], hostId: p.id },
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
        const sent = await t.client.sessions.send({
          conversationId,
          text,
          uploadIds,
          delivery: 'queue',
        });
        return sent.value;
      },
      /**
       * The host has the run and the desktop never hears of it: the link breaks in the transaction
       * that writes it. The run was sent while the link was away.
       */
      async loseAnswer(runId: string) {
        const { db } = p.host.core;
        const write = db.write.bind(db);
        const spy = vi.spyOn(db, 'write').mockImplementation(((fn: never) => {
          const value: unknown = write(fn);
          if (db.conn.prepare('select 1 from link_runs where run_id = ?').get(runId)) {
            spy.mockRestore();
            p.server.link.cut({ refuse: true });
          }
          return value;
        }) as typeof db.write);
        p.server.link.restore();
        await until(() => this.hostRunsOf(runId)).toHaveLength(1);
        await until(() => p.cores().current(p.id)).toBeUndefined();
      },
      /** The run was sent, and the link broke before the host heard of it. */
      async loseRequest(runId: string) {
        const { db } = t.core;
        const write = db.write.bind(db);
        const state = db.conn.prepare('select state from host_runs where run_id = ?').pluck();
        const spy = vi.spyOn(db, 'write').mockImplementation(((fn: never) => {
          const value: unknown = write(fn);
          if (state.get(runId) === 'dispatching') {
            spy.mockRestore();
            p.server.link.cut({ refuse: true });
          }
          return value;
        }) as typeof db.write);
        p.server.link.restore();
        await until(() => state.get(runId)).toBe('dispatching');
        await until(() => p.cores().current(p.id)).toBeUndefined();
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

/** A host that is not ours: it changes one of its answers. The result makes it honest again. */
export function lie(
  h: Awaited<ReturnType<ReturnType<typeof mirrorPair>>>,
  area: string,
  name: string,
  change: (answer: never) => object,
) {
  const session = h.p.cores().current(h.p.id)!;
  const { call } = session;
  const over = <T extends object>(whole: T, key: string, value: unknown): T =>
    new Proxy(whole, { get: (all, asked) => (asked === key ? value : Reflect.get(all, asked)) });
  const services = Reflect.get(call.hostlink, area) as Record<string, (input: unknown) => unknown>;
  const answer = async (input: unknown) => change((await services[name]!(input)) as never);
  const hostlink = over(call.hostlink, area, over(services, name, answer));
  Object.assign(session, { call: over(call, 'hostlink', hostlink) });
  return () => Object.assign(session, { call });
}
