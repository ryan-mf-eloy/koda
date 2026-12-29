import { posix } from 'node:path';
import { KodaError } from '../../kernel';
import { DOOR_FOLDER, DOOR_NAME, DOOR_PORT, LINUX_LAUNCH } from './linux-script';

/** What a sandboxed command on a host may touch (L09 §5.10), as real paths of the host. */
export interface HostFence {
  read: readonly string[];
  write: readonly string[];
  /** Closed whatever else is open. */
  denied: readonly string[];
  /** Folders inside a denied one that can be read all the same. */
  kept: readonly string[];
}

export interface Launch {
  argv: readonly string[];
  cwd: string;
  fence: HostFence;
  /** The folder of this command among the files of Koda on the host. */
  box: string;
  /** The program that leads from inside the sandbox to the egress proxy of this computer. */
  bridge: string | null;
  terminal?: boolean;
}

export const doorFolder = (box: string) => posix.join(box, DOOR_FOLDER);
export const doorOf = (box: string) => posix.join(doorFolder(box), DOOR_NAME);

/** The name of a socket has to fit into `sockaddr_un` on every system that Koda reaches. */
export const doorFits = (box: string) => Buffer.byteLength(doorOf(box)) < 104;

/** The command that runs `argv` in bubblewrap. No secret is in it: other users of a host see it. */
export function launchLinux({ argv, cwd, fence, box, bridge, terminal }: Launch): string[] {
  const lists = [
    ['r', fence.read],
    ['w', fence.write],
    ['d', fence.denied],
    ['k', fence.kept],
  ] as const;
  const paths = [cwd, ...lists.flatMap(([, list]) => list)];
  // The script keeps one path on each line.
  if (paths.some((path) => !posix.isAbsolute(path) || /[\n\0]/.test(path) || path === '/'))
    throw new KodaError('guardrail.denied', { params: { reason: 'sandbox_unavailable' } });
  return [
    '/bin/sh',
    '-c',
    LINUX_LAUNCH,
    'koda',
    box,
    cwd,
    bridge ?? '',
    terminal ? 'pty' : '',
    ...lists.flatMap(([name, list]) => list.flatMap((path) => [name, path])),
    '--',
    ...argv,
  ];
}

/** The way out as programs know it. The credential is one of this command alone (L09 §5.11). */
export function doorVariables(proxyUrl: string): Record<string, string> {
  const { username, password } = new URL(proxyUrl);
  const at = `${username}:${password}@127.0.0.1:${DOOR_PORT}`;
  const http = `http://${at}`;
  const socks = `socks5h://${at}`;
  return {
    HTTP_PROXY: http,
    HTTPS_PROXY: http,
    http_proxy: http,
    https_proxy: http,
    ALL_PROXY: socks,
    all_proxy: socks,
  };
}
