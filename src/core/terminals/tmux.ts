import * as z from 'zod';
import { isId } from '@koda/contracts/ids';
import { KodaError } from '../kernel';
import type { Workspace } from '../workspace';
import type { TerminalDeps } from './ports';

const connection = z.object({ tmux: z.boolean(), signal: z.instanceof(AbortSignal) });
const status = z.object({ exitCode: z.union([z.literal(0), z.literal(1)]), signal: z.null() });
const CONTROL_TIMEOUT_MS = 10_000;
export type HostLink = z.infer<typeof connection> & { hostId: string };

export function remoteHost(id: unknown) {
  return isId('hst', id) && id !== 'hst_local';
}
export function currentLink(d: TerminalDeps, hostId: string) {
  if (!remoteHost(hostId)) return;
  try {
    const link = connection.safeParse(d.hosts?.connection(hostId));
    if (link.success && !link.data.signal.aborted) return { ...link.data, hostId };
  } catch {
    // The broker can be unavailable during shutdown.
  }
  return undefined;
}
export function requireLink(d: TerminalDeps, hostId: string) {
  const link = currentLink(d, hostId);
  if (!link) throw new KodaError('core.no_host');
  return link;
}
export function checkLink(d: TerminalDeps, link?: HostLink) {
  if (!link) return;
  const active = requireLink(d, link.hostId);
  if (active.signal !== link.signal || active.tmux !== link.tmux)
    throw new KodaError('core.no_host');
}
export function sessionName(id: string) {
  if (!isId('trm', id)) throw new KodaError('rpc.invalid_input');
  return 'koda-' + id;
}

export function tmuxSession(d: TerminalDeps, link: HostLink, ws: Workspace, id: string) {
  const name = sessionName(id);
  if (
    !link.tmux ||
    ws.platform === 'win32' ||
    ws.target.kind !== 'host' ||
    ws.target.hostId !== link.hostId
  )
    throw new KodaError('core.no_host');
  // The '=' prefix forbids tmux's prefix and pattern matching when the original session is gone.
  const target = ['-t', '=' + name];
  async function run(args: string[], cwd = '/', signal = link.signal) {
    checkLink(d, link);
    signal.throwIfAborted();
    const proc = await ws.exec('tmux', args, {
      cwd,
      env: { TERM: 'xterm-256color' },
      signal,
      owner: 'terminal',
      timeoutMs: CONTROL_TIMEOUT_MS,
    });
    try {
      // Drain diagnostics without forwarding them to the terminal stream or recording them.
      for await (const _chunk of proc.output) signal.throwIfAborted();
      const result = status.parse(await proc.exited);
      return result.exitCode === 0;
    } catch (error) {
      proc.kill('SIGKILL');
      await proc.exited.catch(() => undefined);
      throw error;
    }
  }
  async function exists(signal = link.signal) {
    const found = await run(['has-session', ...target], '/', signal);
    checkLink(d, link);
    signal.throwIfAborted();
    return found;
  }
  return {
    attach: ['tmux', 'attach-session', ...target],
    exists,
    async create(cwd: string, cols: number, rows: number, signal: AbortSignal) {
      if (
        !(await run(
          ['new-session', '-d', '-s', name, '-x', String(cols), '-y', String(rows)],
          cwd,
          signal,
        ))
      )
        throw new KodaError('terminal.spawn_failed');
    },
    async kill() {
      const killed = await run(['kill-session', ...target]);
      checkLink(d, link);
      return killed || !(await exists());
    },
  };
}

export async function closeSession(d: TerminalDeps, hostId: string, id: string) {
  try {
    const link = requireLink(d, hostId);
    if (!link.tmux) return false;
    return await tmuxSession(d, link, d.workspace(hostId), id).kill();
  } catch {
    return false;
  }
}
