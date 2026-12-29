import type * as headless from '@xterm/headless';
import type * as native from 'node-pty';
import { createRequire } from 'node:module';
import { PtyCommand, portData, type PtyReply, type PtyPort } from '../api/pty';
import type { Clock } from '../kernel';
import { intake } from './pty-intake';
import { endSession, holdTerminal } from './terminal-session';

// The packages have CommonJS entry points and the native addon remains outside the archive.
const load = createRequire(import.meta.url);
const { Terminal } = load('@xterm/headless') as typeof headless;
// The addon's browser declarations pull lib.dom into the Node-only Core.
const { SerializeAddon } = load('@xterm/addon-serialize') as {
  SerializeAddon: new () => headless.ITerminalAddon & {
    serialize(options: { scrollback: number }): string;
  };
};
const { spawn } = load('node-pty') as typeof native;

function running(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function run(
  clock: Clock,
  cmd: Extract<PtyCommand, { op: 'spawn' }>,
  send: (msg: PtyReply) => void,
) {
  const { id, command, args, cwd, env, cols, rows, scrollback } = cmd;
  const screen = new Terminal({ cols, rows, scrollback, allowProposedApi: true, logLevel: 'off' });
  const serializer = new SerializeAddon();
  screen.loadAddon(serializer);
  const pty = spawn(command, args, {
    cwd,
    env,
    cols,
    rows,
    name: 'xterm-256color',
    useConpty: true,
  });
  const release = holdTerminal(pty);
  let seq = 0,
    disposed = false,
    ended = false;
  const input = intake(
    clock,
    pty,
    (data, parsed) => {
      seq++;
      screen.write(data, () => {
        if (!disposed) send({ op: 'output', id, data });
        parsed();
      });
    },
    () => running(pty.pid),
  );
  pty.onData((data) => {
    if (!disposed) input.push(data);
  });
  pty.onExit(({ exitCode, signal }) => {
    ended = true;
    release();
    if (disposed) return;
    input.flush();
    screen.write('', () => {
      if (!disposed) send({ op: 'exit', id, code: signal ? null : (exitCode ?? null) });
    });
  });
  function resize(cols: number, rows: number) {
    if (ended) return;
    input.flush();
    try {
      pty.resize(cols, rows);
    } catch (error) {
      // ConPTY knows the exit code before the socket has drained and node-pty emits onExit.
      if (error instanceof Error && error.message === 'Cannot resize a pty that has already exited')
        return;
      throw error;
    }
    screen.write('', () => {
      if (!disposed) screen.resize(cols, rows);
    });
  }
  function kill() {
    if (ended) return;
    endSession(pty.pid);
    pty.kill();
  }
  function snapshot(ticket: number, lines = scrollback) {
    input.flush();
    const position = seq;
    screen.write('', () => {
      if (disposed) return;
      let data = serializer.serialize({ scrollback: lines });
      while (Buffer.byteLength(data) > 16 * 1024 * 1024 && lines > 0) {
        lines = Math.floor(lines / 2);
        data = serializer.serialize({ scrollback: lines });
      }
      send({ op: 'snapshot', id, ticket, value: { kind: 'snapshot', seq: position, data } });
    });
  }
  send({ op: 'ready', id, pid: pty.pid });
  return {
    handle(message: PtyCommand) {
      switch (message.op) {
        case 'write':
          if (!ended) pty.write(message.data);
          break;
        case 'resize':
          resize(message.cols, message.rows);
          break;
        case 'pause':
          input.hold(true);
          break;
        case 'resume':
          input.hold(false);
          break;
        case 'ack':
          input.ack(message.bytes);
          break;
        case 'kill':
          kill();
          break;
        case 'snapshot':
          snapshot(message.ticket, message.lines);
          break;
      }
    },
    dispose() {
      disposed = true;
      input.dispose();
      screen.dispose();
      kill();
      release();
    },
  };
}
export function servePty(clock: Clock, port: PtyPort, exit: () => void) {
  const children = new Map<number, ReturnType<typeof run>>();
  function release(id: number) {
    const child = children.get(id);
    children.delete(id);
    child?.dispose();
  }
  port.on('close', () => {
    for (const id of children.keys()) release(id);
    exit();
  });
  port.on('message', (event) => {
    const parsed = PtyCommand.safeParse(portData(event));
    if (!parsed.success) {
      port.close();
      exit();
      return;
    }
    const command = parsed.data;
    const { id } = command;
    try {
      if (command.op === 'spawn') {
        if (!children.has(id))
          children.set(
            id,
            run(clock, command, (message) => port.postMessage(message)),
          );
      } else if (command.op === 'release') release(id);
      else children.get(id)?.handle(command);
    } catch {
      release(id);
      port.postMessage({ id, op: 'failed' });
    }
  });
  port.start?.();
}
