import type { SpawnedProcess } from '../../../processes';

/** What an MCP server on an SSH host needs of it (L15 §5.15, L24b §5.34). Paths are those of the host. */
export interface McpHostMachine {
  /** The folder of the MCP servers of this desktop there: `~/.koda/n/<ns>/mcp`. */
  readonly root: string;
  /** Why no server can be confined there, or null. */
  noSandbox(): string | null;
  /**
   * Runs a fixed text of `sh` with these arguments, which any user of the host can read. Gives what
   * it said. Rejects with `mcp.install_failed` when it fails or takes too long.
   */
  script(
    text: string,
    args: readonly string[],
    options: { signal: AbortSignal; timeoutMs?: number },
  ): Promise<string>;
  /**
   * The program of the runtime that Koda keeps there (L24b §5.34). Undefined without the consent of a
   * person for it.
   */
  managed(kind: 'node' | 'uv', signal: AbortSignal): Promise<string | undefined>;
  /** Null when nothing is there. */
  realpath(path: string): Promise<string | null>;
  isFile(path: string): Promise<boolean>;
  read(path: string, limit: number): Promise<Buffer<ArrayBuffer>>;
  /** The bytes are read over the link and counted on this computer. */
  sha256(path: string, signal: AbortSignal): Promise<string>;
  /** A new private file. */
  write(path: string, bytes: Uint8Array): Promise<void>;
  /** Starts it with pipes. It ends with the link, and its values are part of the input (L24b §5.6). */
  spawn(
    server: {
      id: string;
      command: string;
      args: readonly string[];
      cwd: string;
      env: Readonly<Record<string, string>>;
      confined?: { read: readonly string[]; write: readonly string[]; hosts: readonly string[] };
    },
    signal: AbortSignal,
  ): Promise<HostServer>;
}
export interface HostServer {
  child: SpawnedProcess;
  /** Whether it ended because the host went away. Settles when that is known. */
  lost: Promise<boolean>;
}
