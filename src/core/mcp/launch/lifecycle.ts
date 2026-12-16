import { KodaError, type CancelTimer } from '../../kernel';
import { publishEvent } from '../../db';
import type { McpLauncher } from '../ports';
import { readServer, type Server } from './records';
import type { State } from './views';
import type { Kind } from './commands';
import type { Deps, Preview } from './prepare';
import { createLogs } from './logs';
import { launchPolicy } from './endpoint';

type Reason = 'preview' | 'use';
import { openSession, type Session } from './session';
interface Entry {
  controller: AbortController;
  state: State;
  ready?: Session;
  pending?: Promise<Session>;
  timer?: CancelTimer;
  failures: number[];
}
export function errorOf(e: unknown) {
  return e instanceof KodaError ? e : new KodaError('mcp.spawn_failed');
}
export function createLifecycle(d: Deps) {
  const entries = new Map<string, Entry>();
  const streams = new Map<string, ReturnType<typeof createLogs>>();
  function logs(id: string) {
    const existing = streams.get(id);
    if (existing) return existing;
    const next = createLogs(d, id);
    streams.set(id, next);
    return next;
  }
  let closed = false;
  function notify(
    row: Server,
    name: 'mcp.server_started' | 'mcp.server_stopped' | 'mcp.server_failed',
    error?: KodaError,
  ) {
    d.db.write((tx) => {
      publishEvent(
        d,
        tx,
        name,
        'system',
        error ? { serverId: row.id, code: error.code } : { serverId: row.id },
      );
      d.feed.append(tx, [{ topic: 'mcp', entityId: row.id, op: 'invalidate' }]);
    });
  }
  async function end(s: Session) {
    s.idle?.();
    s.ping?.();
    try {
      await s.peer.close().catch(() => {});
    } finally {
      await s.open.close();
    }
  }
  async function stop(id: string) {
    const e = entries.get(id);
    entries.delete(id);
    d.onInvalidate(id);
    if (!e) return;
    e.controller.abort();
    e.timer?.();
    const session = e.ready;
    if (session) {
      await end(session);
      notify(session.row, 'mcp.server_stopped');
    } else await e.pending?.catch(() => {});
  }
  function idle(s: Session) {
    if (s.row.config.idleStopMs > 0 && !s.active)
      s.idle = d.clock.setTimer(s.row.config.idleStopMs, () => {
        void stop(s.row.id);
      });
  }
  async function fail(e: Entry, row: Server, error: KodaError) {
    const id = row.id;
    if (entries.get(id) !== e || e.state.status === 'error') return;
    e.controller.abort();
    d.onInvalidate(id);
    if (e.ready) {
      const s = e.ready;
      delete e.ready;
      await end(s);
    }
    if (entries.get(id) !== e) return;
    e.state = { status: 'error', error: error.messageRef };
    logs(id).append(error.code);
    if (error.code === 'mcp.consent_required') {
      d.db.write((tx) => {
        tx.conn
          .prepare(
            'UPDATE mcp_servers SET enabled=0,consented_hash=NULL WHERE id=? AND config_hash=?',
          )
          .run(id, row.hash);
        publishEvent(d, tx, 'mcp.consent_required', 'system', { serverId: id });
        d.feed.append(tx, [{ topic: 'mcp', entityId: id, op: 'invalidate' }]);
      });
      return;
    }
    if (error.code === 'mcp.auth_required') e.state.attention = 'auth';
    if (error.code === 'mcp.runtime_missing') e.state.attention = 'runtime-missing';
    if (
      !readServer(d, id).enabled ||
      !['mcp.spawn_failed', 'mcp.initialize_timeout'].includes(error.code)
    )
      return;
    const now = d.clock.now();
    e.failures = e.failures.filter((t) => now - t < 600000);
    e.failures.push(now);
    if (e.failures.length >= 5) {
      notify(row, 'mcp.server_failed', error);
      return;
    }
    const delay = 1000 * 2 ** (e.failures.length - 1) * (0.8 + 0.4 * d.random());
    e.timer = d.clock.setTimer(Math.round(delay), () => {
      if (entries.get(id) !== e) return;
      delete e.timer;
      void acquire(id, 'use').then(
        (lease) => lease.release(),
        () => {},
      );
    });
  }
  function ping(e: Entry, s: Session, delay: number, missed = 0) {
    s.ping = d.clock.setTimer(delay, () => {
      if (e.controller.signal.aborted) return;
      void s.peer.client.ping({ timeout: 15000 }).then(
        () => {
          if (!e.controller.signal.aborted) ping(e, s, Math.min(delay * 2, 300000));
        },
        () => {
          if (e.controller.signal.aborted) return;
          if (missed >= 2) void fail(e, s.row, new KodaError('mcp.spawn_failed'));
          else ping(e, s, s.row.config.transport === 'stdio' ? 30000 : 60000, missed + 1);
        },
      );
    });
  }
  function entry(failures: number[] = []): Entry {
    return { controller: new AbortController(), state: { status: 'starting' }, failures };
  }
  async function acquire(id: string, reason: Reason, signal?: AbortSignal) {
    if (closed || signal?.aborted) throw new KodaError('rpc.cancelled');
    const row = readServer(d, id);
    if (row.hash !== row.accepted) throw new KodaError('mcp.consent_required');
    if (!row.enabled && reason === 'use') throw new KodaError('mcp.not_running');
    let e = entries.get(id);
    if (e?.controller.signal.aborted && e.state.status !== 'error')
      throw new KodaError('mcp.not_running');
    if (e?.timer || (e && e.failures.length >= 5)) throw new KodaError('mcp.not_running');
    if (!e || (!e.pending && !e.ready)) {
      const fresh = entry(e?.failures);
      entries.set(id, fresh);
      e = fresh;
      fresh.pending = openSession(d, row, logs(row.id), fresh.controller, reason)
        .then((s) => {
          fresh.ready = s;
          fresh.state = { status: 'running' };
          if (s.open.endpoint.transport === 'stdio')
            void s.open.endpoint.child.exited.then(() =>
              fail(fresh, row, new KodaError('mcp.spawn_failed')),
            );
          ping(fresh, s, row.config.transport === 'stdio' ? 30000 : 60000);
          notify(row, 'mcp.server_started');
          return s;
        })
        .catch(async (err) => {
          const error = errorOf(err);
          await fail(fresh, row, error);
          throw error;
        })
        .finally(() => {
          delete fresh.pending;
        });
    }
    const s = e.ready ?? (await e.pending);
    if (!s || entries.get(id) !== e || s.row.hash !== row.hash)
      throw new KodaError('mcp.not_running');
    s.idle?.();
    s.active++;
    let released = false;
    const release = () => {
      if (!released) {
        released = true;
        s.active--;
        if (e?.ready === s && !e.controller.signal.aborted) idle(s);
      }
    };
    if (signal?.aborted) {
      release();
      throw new KodaError('rpc.cancelled');
    }
    return { peer: s.peer, policy: launchPolicy(row), release };
  }
  async function stopRuntime(kind: Kind) {
    const ids = [...entries].filter(([, e]) => e.ready?.open.managed === kind).map(([id]) => id);
    await Promise.all(ids.map(stop));
    return ids;
  }
  const stopAll = async () => {
    await Promise.all([...entries.keys()].map(stop));
  };
  const logStream: McpLauncher['logs'] = ({ serverId, after }, caller) => {
    readServer(d, serverId);
    return logs(serverId).read(after, caller.signal);
  };
  return {
    acquire,
    stop,
    stopAll,
    stopRuntime,
    logs: logStream,
    state: (id: string) => entries.get(id)?.state,
    async draft(row: Server, preview?: Preview) {
      const e = entry();
      const s = await openSession(d, row, logs(row.id), e.controller, 'preview', preview, true);
      const timeout = d.clock.setTimer(15000, () => e.controller.abort());
      try {
        return {
          protocolVersion: s.peer.protocolVersion,
          tools: await d.listDraftTools(s.peer, e.controller.signal),
        };
      } finally {
        timeout();
        await end(s);
        streams.get(row.id)?.close();
        streams.delete(row.id);
      }
    },
    async close() {
      closed = true;
      await stopAll();
      for (const stream of streams.values()) stream.close();
    },
  };
}
