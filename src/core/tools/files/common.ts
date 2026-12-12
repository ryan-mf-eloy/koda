import { createHash } from 'node:crypto';
import { KodaError } from '../../kernel';
import { insideGitDir, scopeError } from '../../workspace';
import type { ResultStore } from '../result-store/result-store';
import type { ToolTaint } from '../ports';
import { GROUP_TIMEOUTS, DEFAULT_MAX_RESULT_TOKENS, type ToolCtx } from '../registry/spec';

/** Shared parts of the file tools (L08 §5.10 "Files"). */

/**
 * What each session last read of a file (L08 §5.10 `write_file`): an overwrite needs a read of
 * the file after its current mtime. In memory: after a Core restart the agent reads again.
 */
export interface ReadLedger {
  record(sessionId: string, realPath: string, mtimeMs: number): void;
  readAt(sessionId: string, realPath: string): number | null;
  forget(sessionId: string): void;
}

export function createReadLedger(): ReadLedger {
  const sessions = new Map<string, Map<string, number>>();
  return {
    record(sessionId, realPath, mtimeMs) {
      const files = sessions.get(sessionId) ?? new Map<string, number>();
      files.set(realPath, mtimeMs);
      sessions.set(sessionId, files);
    },
    readAt: (sessionId, realPath) => sessions.get(sessionId)?.get(realPath) ?? null,
    forget: (sessionId) => void sessions.delete(sessionId),
  };
}

export interface FileToolDeps {
  ledger: ReadLedger;
  results: ResultStore;
  taint: Pick<ToolTaint, 'fileTainted' | 'fileWritten'>;
}

/** Tells G a file tool wrote `realPath` with `bytes` (L09 §5.15 effect 5). */
export function recordWrite(deps: FileToolDeps, ctx: ToolCtx, realPath: string, bytes: Uint8Array) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  deps.taint.fileWritten?.({ sessionId: ctx.sessionId, runId: ctx.runId, realPath, sha256 });
}

export const FILE_BASE = {
  group: 'files' as const,
  origin: 'native' as const,
  timeout: GROUP_TIMEOUTS.files,
  maxResultTokens: DEFAULT_MAX_RESULT_TOKENS,
  deferred: false,
  available: () => true,
};

/** Resolves against the working root (L09 §5.9 steps 1–3); writes never touch `.git`. */
export async function resolveFor(ctx: ToolCtx, path: string, access: 'read' | 'write') {
  const resolved = await ctx.scope.resolvePath(path, access);
  if (access === 'write' && insideGitDir(resolved.real)) {
    throw scopeError('git_internal', resolved.real);
  }
  return resolved;
}

export function tooLarge(detail: string): KodaError {
  return new KodaError('tool.invalid_input', { params: { reason: 'too_large' }, detail });
}

export const utf8 = new TextEncoder();

/** True when the first 8 KB hold a NUL byte or are not valid UTF-8. */
export function looksBinary(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 8192);
  if (head.includes(0)) return true;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, safeEnd(head)));
    return false;
  } catch {
    return true;
  }
}

/** Cut before a trailing partial UTF-8 sequence so a slice does not look binary. */
function safeEnd(bytes: Uint8Array): number {
  const end = bytes.length;
  for (let back = 1; back <= 3 && end - back >= 0; back += 1) {
    const b = bytes[end - back] ?? 0;
    if ((b & 0xc0) === 0xc0) return end - back;
    if ((b & 0x80) === 0) return end;
  }
  return end;
}

export function lineCount(text: string): number {
  if (text === '') return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}
