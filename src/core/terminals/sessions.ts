import { monitorPorts } from './port-monitor';
import { AsyncIteratorClass } from '@orpc/contract';
import type { TerminalView } from '@koda/contracts/entities/terminals';
import type { ConnectionCaller } from '@koda/contracts/rpc/connection-service';
import { KodaError } from '../kernel';
import { terminalRows } from './rows';
import { launchPlan, type Intent } from './launch';
import { runPty } from './lifetime';
import type { TerminalDeps, TerminalSessions } from './ports';

type Live = ReturnType<typeof runPty>;
export function createTerminals(d: TerminalDeps): TerminalSessions {
  const rows = terminalRows(d);
  const monitor = monitorPorts(d);
  const running = new Map<string, Live>();
  const pending = new Map<string, { controller: AbortController; started: Promise<void> }>();
  let closed = false;
  function allowed(row: TerminalView, caller: ConnectionCaller) {
    return (
      !caller.principal.startsWith('agent:') &&
      (row.kind !== 'signin' || caller.principal === 'local-desktop')
    );
  }
  function get(id: string, caller: ConnectionCaller) {
    const row = rows.requireRow(id);
    if (!allowed(row, caller)) throw new KodaError('rpc.forbidden');
    return row;
  }
  function active(id: string, caller: ConnectionCaller) {
    const row = get(id, caller);
    const item = running.get(id);
    if (!item) throw new KodaError(row.state === 'lost' ? 'terminal.lost' : 'terminal.exited');
    return item;
  }
  function ok(changeSeq = d.feed.head()) {
    return { value: { ok: true as const }, changeSeq };
  }
  async function launch(intent: Intent) {
    const plan = await launchPlan(d, intent);
    if (closed) throw new KodaError('core.shutting_down');
    plan.signal?.throwIfAborted();
    const { view, env, ws, argv, scrollback, timeoutMs, prefill } = plan;
    const { id, cols, rows: height, cwd } = view;
    const controller = new AbortController();
    const signal = plan.signal
      ? AbortSignal.any([controller.signal, plan.signal])
      : controller.signal;
    rows.reserve(view);
    let resolve: () => void = () => {};
    const started = new Promise<void>((done) => {
      resolve = done;
    });
    pending.set(id, { controller, started });
    let proc;
    try {
      proc = await ws.spawn(argv, {
        owner: 'terminal',
        cwd,
        env,
        signal,
        timeoutMs,
        stdin: 'pipe',
        pty: { cols, rows: height, term: 'xterm-256color', scrollback },
      });
      if (!proc.pty || signal.aborted || closed || !rows.current(id))
        throw new KodaError('terminal.spawn_failed');
      if (prefill) proc.write(Buffer.from(prefill));
      const changeSeq = rows.transition(id, 'running');
      const listener = monitor.add(id, proc.pid, view);
      const item = runPty(d, rows, view, proc, proc.pty, listener.hint);
      running.set(id, item);
      const remove = () => {
        running.delete(id);
        listener.remove();
      };
      void item.exited.then(remove, remove);
      return { id, exited: item.exited, result: { value: rows.requireRow(id), changeSeq } };
    } catch {
      proc?.kill('SIGKILL');
      proc?.pty?.dispose?.();
      if (!closed) rows.transition(id, 'exited');
      throw new KodaError('terminal.spawn_failed');
    } finally {
      pending.delete(id);
      resolve();
    }
  }
  async function kill(id: string) {
    const waiting = pending.get(id);
    if (waiting) {
      waiting.controller.abort();
      await waiting.started;
    }
    const item = running.get(id);
    if (item) {
      item.stop();
      await item.exited;
    }
  }
  async function* stored(row: TerminalView) {
    const data = row.kind === 'signin' ? '' : await rows.read(row.id);
    yield { type: 'snapshot', value: { kind: 'snapshot', seq: 0, data }, cursor: 0 } as const;
    yield {
      type: 'items' as const,
      items: [{ kind: 'exit' as const, code: row.exitCode }],
      cursor: 0,
    };
    yield { type: 'end', reason: 'completed' } as const;
  }
  return {
    current: rows.current,
    async spawnForSignIn(login) {
      const { id, exited } = await launch({ login });
      return { id, exited };
    },
    async runScript(script) {
      const { id, exited } = await launch({ script });
      return { id, exitCode: await exited };
    },
    ports: monitor.ports,
    listeners: monitor.listeners,
    onPortsChanged: monitor.onPortsChanged,
    activeCount: () => running.size,
    async close() {
      closed = true;
      await monitor.close();
      for (const [id, { controller }] of pending) {
        controller.abort();
        rows.transition(id, 'exited');
      }
      try {
        await Promise.all([...running.keys()].map(kill));
      } finally {
        d.pty.close();
      }
    },
    service: {
      listTerminals: ({ worktreeId }, caller) =>
        rows.list(worktreeId).filter((row) => allowed(row, caller)),
      async createTerminal(user, caller) {
        if (caller.principal.startsWith('agent:')) throw new KodaError('rpc.forbidden');
        return (await launch({ user })).result;
      },
      writeTerminal({ id, data }, caller) {
        active(id, caller).proc.write(Buffer.from(data));
        return ok();
      },
      resizeTerminal({ id, cols, rows: height }, caller) {
        const size = { cols, rows: height };
        active(id, caller).pty.resize(size);
        return ok(rows.update(id, size));
      },
      renameTerminal({ id, title }, caller) {
        get(id, caller);
        return ok(rows.update(id, { title: d.redactor.redact(title).text.slice(0, 256) }));
      },
      async killTerminal({ id }, caller) {
        get(id, caller);
        await kill(id);
        return ok();
      },
      async closeTerminal({ id }, caller) {
        get(id, caller);
        await kill(id);
        return ok(rows.remove(id));
      },
      async attachTerminal({ id, after }, caller) {
        await pending.get(id)?.started;
        const row = get(id, caller);
        const cancel = new AbortController();
        const signal = caller.signal
          ? AbortSignal.any([caller.signal, cancel.signal])
          : cancel.signal;
        const reader = running.get(id)?.output.attach(after, { ...caller, signal }) ?? stored(row);
        return new AsyncIteratorClass(
          () => reader.next(),
          async () => {
            cancel.abort();
            await reader.return(undefined);
          },
        );
      },
    },
  };
}
