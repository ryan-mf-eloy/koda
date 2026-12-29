import type { Duplex, Readable, Writable } from 'node:stream';
import type { KodaErrorCode } from '../kernel';
import type { HostLinkState } from '@koda/contracts/views/hosts';
import type { SftpSession } from './ssh';

/**
 * What the rest of the Core uses to reach a host (L24b §4.1, §5.1). Consumers: the drivers and the
 * workspace (B2), the installer (H) and the link to a host Core (C1). None of them sees `ssh2`.
 */

/**
 * Who a channel is for. `control` always finds one: a stop, a kill, the collection after a lost
 * link. `long` is a stream, a terminal, a watcher or the file transfer. Everything else is `short`.
 */
export type ChannelClass = 'control' | 'short' | 'long';

export interface ExecOptions {
  class: ChannelClass;
  signal?: AbortSignal;
  pty?: { cols: number; rows: number; term: string };
  /** Only for Koda's own Git calls, with the host's switch on (L24b §5.2). */
  forwardAgent?: boolean;
}

/** One command on the host. Its streams end with the connection. */
export interface HostChannel {
  readonly stdin: Writable;
  readonly stdout: Readable;
  readonly stderr: Readable;
  /**
   * After both outputs were read to their end. Both are null when the host named neither. Rejects with `host.offline` when the connection
   * ended first: then nobody knows whether the command ended.
   */
  readonly exited: Promise<{ code: number | null; signal: string | null }>;
  resize(cols: number, rows: number): void;
  /** Ends the channel. A command without a terminal only loses its pipes by it. */
  close(): void;
}

/** A connection that passed the key check and the login. It is over when `lost` settles. */
export interface HostLink {
  readonly hostId: string;
  /** This desktop's name on the host (L24b §2.1). */
  readonly namespace: string;
  readonly platform: 'posix' | 'windows';
  /** The software that the server names in its first line. */
  readonly server: string;
  /**
   * Starts one command. `command` is one of the fixed texts of L24b §5.5: what varies goes to its
   * input. `host.busy` after 30 s without a free channel, `host.offline` without a connection.
   */
  exec(command: string, options: ExecOptions): Promise<HostChannel>;
  /** A channel of the class `long`. The caller ends it. */
  sftp(signal?: AbortSignal): Promise<SftpSession>;
  /** Reaches an address or a socket as the host sees it. */
  dial(
    to: { host: string; port: number } | { socketPath: string },
    signal?: AbortSignal,
  ): Promise<Duplex>;
  /**
   * Listens on the host and gives each connection to `accept`. Port 0 lets the host choose.
   * `host.forwarding_denied` when its server does not allow it.
   */
  listen(
    at: { port: number } | { socketPath: string },
    accept: (stream: Duplex) => void,
  ): Promise<{ port: number | null; close(): Promise<void> }>;
  readonly lost: Promise<void>;
}

export interface LinkStatus {
  state: HostLinkState;
  /** Why the last attempt ended, or the reason that waits for a person. */
  error: KodaErrorCode | null;
  /** The jump host that stands in the way, when it is not this host itself. */
  via: string | null;
}

/** Work that wants a host. While one is held, a lost link comes back on its own. */
export interface HostHold {
  release(): void;
}

export interface HostConnections {
  /**
   * The link, made when there is none. It never asks a person: a changed key, a rejected login or a
   * question of the host rejects with its code of L24b §6 and stays that way until a person acts.
   * Calls at the same time share one attempt.
   */
  need(hostId: string, signal?: AbortSignal): Promise<HostLink>;
  /** The link that is up now. */
  current(hostId: string): HostLink | undefined;
  status(hostId: string): LinkStatus;
  hold(hostId: string): HostHold;
  /** After each change of a state, in order. */
  onStatus(listener: (hostId: string, now: LinkStatus, before: LinkStatus) => void): () => void;
}
