/**
 * Ports of the workspace module (L08 §5.7, L09 §5.9): file access for tools and rewind. Frozen at
 * the M3 contract freeze as the name and the methods below; T adds methods but does not rename or
 * remove what other packages consume.
 */

// ---------------------------------------------------------------------------------------------
// Offered

export interface WorkspaceFile {
  path: string;
  bytes: Uint8Array;
  mode: number;
  sha256: string;
}

/** `LocalWorkspace` at M3; host workspaces arrive with L24b (M10). */
export interface Workspace {
  read(path: string): Promise<WorkspaceFile | null>;
  /** Temp-and-rename write; returns the new content's sha256. */
  write(path: string, bytes: Uint8Array, mode?: number): Promise<string>;
  /** Moves to the OS trash (L08 AC 9). */
  trash(path: string): Promise<void>;
  /** Loopback ports with a listener (U's `web-fetch` loopback exception). */
  listListeningPorts(): Promise<readonly number[]>;
}
