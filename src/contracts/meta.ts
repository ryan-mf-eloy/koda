/**
 * Per-procedure metadata (L01 §3.2), zod-free so every client can read it. A contract test keeps
 * the keys equal to the procedure paths of `rpc/`.
 */
export type ProcedureKind = 'query' | 'command' | 'stream';
export type ProcedureAccess = 'local-only' | 'remote-allowed' | 'remote-with-approval';

export interface ProcedureMeta {
  kind: ProcedureKind;
  access: ProcedureAccess;
  /** Contract `<major>.<minor>` that introduced the procedure. */
  since: string;
  /** Input and output are never logged. */
  sensitive?: boolean;
}

export const meta = {
  'system.ping': { kind: 'query', access: 'remote-allowed', since: '0.1' },
  'system.info': { kind: 'query', access: 'local-only', since: '0.1' },
  'system.boot': { kind: 'query', access: 'remote-allowed', since: '0.1' },
  'feed.changes': { kind: 'stream', access: 'remote-allowed', since: '0.1' },
} as const satisfies Record<string, ProcedureMeta>;

export type ProcedurePath = keyof typeof meta;

export function procedureMeta(path: string): ProcedureMeta | undefined {
  return Object.hasOwn(meta, path) ? meta[path as ProcedurePath] : undefined;
}

/** `capabilities` entries advertised by `system.hello`/`system.boot`: `<path>@<since>`. */
export function capabilities(): string[] {
  return Object.entries(meta).map(([path, m]) => `${path}@${m.since}`);
}
