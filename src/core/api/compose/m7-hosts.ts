import type { AutomationServices } from '@koda/contracts/rpc/connection-service';
import type { WriteTx } from '../../db';
import type { EngineRuns } from '../../engine';
import type { AutomationsDeps } from '../../work/automations';
import {
  createHostWork,
  noHosts,
  type HostSeam,
  type HostWork,
  type HostWorkDeps,
} from '../../work/hosts';
import type { EventReceivers } from '../../work/intake';
import { late } from './late';
import type { buildAutomations } from './m7-automations';
import type { buildEvents } from './m7-events';
import { homeTools, type HomeParts } from './m7-host-home';
import type { Kernel } from './types';

/**
 * Automations and callers on a host (L18 §5.13, L19 §5.4) over the rest of the Core. The owner of
 * hosts is M10's. Until then there is none, and nothing of this runs.
 */

export interface HostsOwner {
  seam(k: Kernel): HostSeam;
  /** Once, before anything starts. */
  bind(work: HostWork): void;
}

type Hosts = { elsewhere: AutomationsDeps['elsewhere']; receivers: EventReceivers };

interface AgentRow {
  state: string;
  rev: number;
}

export function buildHosts(k: Kernel, owner: HostsOwner | undefined) {
  if (!owner) return undefined;
  const { conn } = k.db;
  const seam = owner.seam(k);
  const work = late<HostWork>('hosts');
  let off = () => {};

  const agent = conn.prepare<[string], AgentRow>('select state, rev from agents where id = ?');
  const memories = conn.prepare<[string], { id: string; text: string }>(
    `select id, title || char(10) || content as text from memories
      where scope = 'agent' and agent_id = ? and status = 'active' and tainted = 0
      order by updated_at desc, id limit 5000`,
  );
  const knowledge = conn.prepare<[string], { itemId: string; name: string; blobId: string }>(
    `select id as itemId, name, blob_id as blobId from knowledge_items
      where agent_id = ? and status = 'indexed' and blob_id is not null order by id limit 5000`,
  );
  const kept = conn
    .prepare<[string]>(
      `select a.id from integration_accounts a
         join integration_grants g on g.integration_id = a.integration_id
        where g.agent_id = ? and g.access <> 'off' and a.is_default = 1 and a.allow_on_hosts = 0`,
    )
    .pluck();
  const account = conn
    .prepare<[string]>(
      "select 1 from integration_accounts where id = ? and allow_on_hosts = 1 and status = 'connected'",
    )
    .pluck();

  function note(
    runs: EngineRuns,
    tx: WriteTx,
    { conversationId, host, at }: Parameters<HostWorkDeps['note']>[1],
  ): void {
    const place = tx.conn
      .prepare<[string], { sessionId: string; ord: number }>(
        `select s.id as sessionId, (select coalesce(max(ord), 0) + 1 from messages
                                     where conversation_id = s.conversation_id) as ord
           from sessions s where s.conversation_id = ? and s.status = 'active'
            and s.sync_state is null`,
      )
      .get(conversationId);
    if (!place) return;
    const messageId = k.ids.next('msg');
    runs.log.append(tx, place.sessionId, {
      type: 'message.created',
      principal: 'system',
      messageId,
      payload: {
        messageId,
        ord: place.ord,
        author: { kind: 'system' },
        blocks: [],
        notice: {
          kind: 'run',
          key: 'automations.ran_on_host',
          params: { host, at: new Date(at).toISOString() },
        },
      },
    });
  }

  const hosts: Hosts = {
    elsewhere: {
      fires: (...args) => work.get().elsewhere.fires(...args),
      changed: (...args) => work.get().elsewhere.changed(...args),
      start: (...args) => work.get().elsewhere.start(...args),
      view: (...args) => work.get().elsewhere.view(...args),
      webhook: (...args) => work.get().elsewhere.webhook(...args),
    },
    receivers: {
      base: (receiver) => work.get().receivers.base(receiver),
      wanted: () => work.get().receivers.wanted(),
    },
  };

  return {
    ...hosts,
    /** When the modules that it reads exist. */
    connect(
      parts: HomeParts & {
        automations: ReturnType<typeof buildAutomations>;
        intake: ReturnType<typeof buildEvents>;
      },
    ): void {
      const { automations, intake, runs } = parts;
      const made = createHostWork({
        db: k.db,
        clock: k.clock,
        feed: k.feed,
        meta: k.meta,
        logger: k.logger.child({ module: 'hosts' }),
        events: k.events,
        domainBus: k.domainBus,
        seam,
        automations: automations.handOver,
        intake: intake.handOver,
        agents: {
          get(id) {
            const row = agent.get(id);
            if (!row || row.state === 'deleting') return undefined;
            const state = row.state === 'archived' || row.state === 'paused' ? row.state : 'active';
            return { state, version: row.rev.toString() };
          },
          mentioned: runs.channels.mentioned,
          memories: (id) => memories.all(id),
          knowledge: (id) => knowledge.all(id),
          keptAccounts: (id) => kept.all(id) as string[],
        },
        accountOnHosts: (id) => account.get(id) !== undefined,
        receivers: { sync: intake.refresh },
        home: homeTools(k, parts),
        note: (tx, input) => {
          note(runs, tx, input);
        },
      });
      work.set(made);
      owner.bind(made);
    },
    start(): void {
      work.get().start();
      const changed = conn.prepare(
        `select 1 from change_feed where change_seq > ?
          and topic in ('agents', 'agent', 'memory', 'skills', 'knowledge') limit 1`,
      );
      let head = k.feed.head();
      off = k.bus.on('feed.appended', (event) => {
        const prior = head;
        head = event.head;
        if (changed.get(prior)) work.get().refresh();
      });
    },
    stop: () => {
      off();
    },
    work,
  };
}

/** `automations.installOnHost` and `uninstallFromHost` next to what the automations serve. */
export function hostServices(
  k: Kernel,
  services: AutomationServices,
  hosts: ReturnType<typeof buildHosts>,
): AutomationServices {
  const done = <T>(value: T) => ({ value, changeSeq: k.feed.head() });
  return {
    ...services,
    automations: {
      ...services.automations,
      installOnHost: async ({ id, hostId, copyKnowledge }) =>
        done(
          hosts
            ? await hosts.work.get().install({ automationId: id, hostId, copyKnowledge })
            : noHosts(),
        ),
      uninstallFromHost: ({ id }) => done(hosts ? hosts.work.get().uninstall(id) : noHosts()),
    },
  };
}
