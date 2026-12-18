import { terminalAuthorization } from './authorization';
import { monitorPorts } from './port-monitor';
import { AsyncIteratorClass } from '@orpc/contract';
import type { TerminalView } from '@koda/contracts/entities/terminals';
import type { ConnectionCaller } from '@koda/contracts/rpc/connection-service';
import { KodaError } from '../kernel';
import { terminalRows } from './rows';
import { launchPlan, type Intent } from './launch';
import { runPty } from './lifetime';
import type { TerminalDeps, TerminalSessions } from './ports';

type Live = ReturnType<typeof runPty> & { generation?: number };
export function createTerminals(d: TerminalDeps): TerminalSessions {
  const rows = terminalRows(d);
  const monitor = monitorPorts(d);
  const access = terminalAuthorization(d);
  const running = new Map<string, Live>();
  const pending = new Map<string, { controller: AbortController; started: Promise<void> }>();
  const preparing = new Map<string, AbortController>();
  let closed = false;
  function projected(row: TerminalView) {
    const generation = running.get(row.id)?.generation;
    const remoteInput = access.list(row.id);
    return {
      ...row,
      ...(generation === undefined ? {} : { generation }),
      ...(remoteInput.length ? { remoteInput } : {}),
    };
  }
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
  async function launch(intent: Intent, check?: () => void) {
    const plan = await launchPlan(d, intent);
    if (closed) throw new KodaError('core.shutting_down');
    check?.();
    if (plan.restart && plan.signal?.aborted) throw new KodaError('terminal.exited');
    plan.signal?.throwIfAborted();
    const { view, env, ws, argv, scrollback, timeoutMs, prefill } = plan;
    const { id, cols, rows: height, cwd } = view;
    const controller = new AbortController();
    const signal = plan.signal
      ? AbortSignal.any([controller.signal, plan.signal])
      : controller.signal;
    if (plan.restart) rows.restart(view);
    else rows.reserve(view);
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
      check?.();
      if (!proc.pty || signal.aborted || closed || !rows.current(id))
        throw new KodaError('terminal.spawn_failed');
      if (prefill) proc.write(Buffer.from(prefill));
      access.invalidate(id);
      const changeSeq = rows.transition(id, 'running');
      const listener = monitor.add(id, proc.pid, view);
      const item: Live = runPty(d, rows, view, proc, proc.pty, listener.hint);
      if (plan.restart) item.generation = changeSeq;
      running.set(id, item);
      const remove = () => {
        running.delete(id);
        listener.remove();
      };
      void item.exited.then(remove, remove);
      return {
        id,
        exited: item.exited,
        result: { value: projected(rows.requireRow(id)), changeSeq },
      };
    } catch (error) {
      proc?.kill('SIGKILL');
      proc?.pty?.dispose?.();
      if (!closed) rows.transition(id, 'exited');
      if (error instanceof KodaError && error.code === 'rpc.forbidden') throw error;
      throw new KodaError('terminal.spawn_failed');
    } finally {
      pending.delete(id);
      resolve();
    }
  }
  async function restart(id: string, caller: ConnectionCaller) {
    const user = get(id, caller);
    if (user.state !== 'exited' || preparing.has(id) || pending.has(id))
      throw new KodaError('rpc.invalid_input');
    return access.run(caller, { path: 'code.restartTerminal', id }, async (check) => {
      access.invalidate(id);
      const controller = new AbortController();
      preparing.set(id, controller);
      try {
        return (await launch({ user, restart: user, signal: controller.signal }, check)).result;
      } finally {
        preparing.delete(id);
      }
    });
  }
  async function terminate(
    path: 'code.killTerminal' | 'code.closeTerminal',
    id: string,
    caller: ConnectionCaller,
  ) {
    const row = get(id, caller);
    return access.run(
      caller,
      { path, id },
      async () => {
        await kill(id);
        return path === 'code.closeTerminal' ? ok(rows.remove(id)) : ok();
      },
      running.get(id),
      preparing.has(id) ? undefined : row,
    );
  }
  async function kill(id: string) {
    access.invalidate(id);
    preparing.get(id)?.abort();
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
    current(id) {
      const row = rows.current(id);
      return row && projected(row);
    },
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
      access.close();
      for (const controller of preparing.values()) controller.abort();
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
        rows
          .list(worktreeId)
          .filter((row) => allowed(row, caller))
          .map(projected),
      async createTerminal(user, caller) {
        const target = { ...user };
        return access.run(
          caller,
          { path: 'code.createTerminal', target: d.redactor.redactValue(target) },
          async (check) => (await launch({ user: target }, check)).result,
        );
      },
      restartTerminal: ({ id }, caller) => restart(id, caller),
      writeTerminal({ id, data }, caller) {
        const live = active(id, caller);
        const send = () => live.proc.write(Buffer.from(data));
        if (caller.principal === 'local-desktop') {
          send();
          return ok();
        }
        return access
          .run(
            caller,
            { path: 'code.writeTerminal', id, bytes: Buffer.byteLength(data) },
            send,
            live,
          )
          .then(() => ok());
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
      killTerminal: ({ id }, caller) => terminate('code.killTerminal', id, caller),
      closeTerminal: ({ id }, caller) => terminate('code.closeTerminal', id, caller),
      async attachTerminal({ id, after, generation }, caller) {
        await pending.get(id)?.started;
        const row = get(id, caller);
        const cancel = new AbortController();
        const signal = caller.signal
          ? AbortSignal.any([caller.signal, cancel.signal])
          : cancel.signal;
        const live = running.get(id);
        const resume = generation === live?.generation ? after : undefined;
        const reader = live?.output.attach(resume, { ...caller, signal }) ?? stored(row);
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
