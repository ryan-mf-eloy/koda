import * as z from 'zod';
import type { ToolClass } from '@koda/contracts/entities/tool';
import type { ShellTarget } from '../argv/types';
import type { CallFacts, PathTarget, Persistence } from '../decide/types';
import { resolvePath } from '../paths/resolve';
import type { DecisionFacts } from '../ports';

/**
 * Builds the `CallFacts` of a call from its canonical args (validated here: they come from a
 * model) and the facts the pipeline already resolved (T's prepare step, adv-m3 guardrails #4).
 * Recognised args: `path`/`paths`/`from`/`to` (file targets), `recursive`, `command`, `cwd`,
 * `env` (a shell line), `url`/`urls`. A fact the caller did not give is derived from the args
 * with the strict reading, so a call decided without T's facts (an approval retry) never gets a
 * wider decision: a tool that writes a named path is treated as a file tool, a recursive delete
 * is counted, a shell `env` blocks allow rules.
 */

const ArgsSchema = z
  .object({
    path: z.string().max(4_096).optional(),
    paths: z.array(z.string().max(4_096)).max(100).optional(),
    from: z.string().max(4_096).optional(),
    to: z.string().max(4_096).optional(),
    recursive: z.boolean().optional(),
    command: z.string().max(65_536).optional(),
    cwd: z.string().max(4_096).optional(),
    env: z.record(z.string().max(128), z.unknown()).optional(),
    url: z.string().max(8_192).optional(),
    urls: z.array(z.string().max(8_192)).max(100).optional(),
  })
  .loose();

export interface ToolFacts {
  persistence?: 'memory' | 'skill' | 'routine' | 'instructions' | null;
  fileTool?: boolean;
}

export interface DeriveOptions {
  toolName: string;
  classes: readonly ToolClass[];
  args: Readonly<Record<string, unknown>>;
  facts: DecisionFacts | undefined;
  /** What the registry declares about the tool (absent for an unknown tool). */
  tool?: ToolFacts | null;
  cwd: string;
  /** Also the path rules the args are resolved with (`posix` | `win32`). */
  shellTarget: ShellTarget;
  /** The realpath the scope roots were resolved with (the host's unless given; tests inject). */
  realpath?: (path: string) => string;
}

function accessOf(classes: readonly ToolClass[]): PathTarget['access'] {
  if (classes.includes('delete')) return 'delete';
  return classes.includes('write') ? 'write' : 'read';
}

function resolveLoose(text: string, o: DeriveOptions): string {
  const cwd = o.cwd;
  try {
    return resolvePath(text, {
      cwd,
      flavour: o.shellTarget,
      ...(o.realpath ? { realpath: o.realpath } : {}),
    });
  } catch {
    // The pipeline's own §5.9 check fails the call; the policy still sees a lexical path.
    return text.startsWith('/') || /^[A-Za-z]:/.test(text) ? text : `${cwd}/${text}`;
  }
}

const persistenceOf = (value: ToolFacts['persistence']): Persistence | null =>
  value === 'instructions' ? 'routine' : (value ?? null);

export function deriveCallFacts(o: DeriveOptions): CallFacts {
  const parsed = ArgsSchema.safeParse(o.args);
  const args = parsed.success ? parsed.data : {};
  const access = accessOf(o.classes);
  const derivedPaths: PathTarget[] = [];
  const add = (text: string | undefined, a: PathTarget['access']) => {
    if (text) derivedPaths.push({ path: resolveLoose(text, o), access: a });
  };
  add(args.path, access);
  for (const p of args.paths ?? []) add(p, access);
  add(args.from, o.classes.includes('write') ? 'write' : 'read');
  add(args.to, 'write');
  const urls = [...(args.url ? [args.url] : []), ...(args.urls ?? [])];
  const f = o.facts ?? {};
  const paths = f.paths ?? derivedPaths;
  const writesNamedPath = paths.some((p) => p.access !== 'read');
  const shell = f.shell ?? {
    ...(args.cwd ? { cwd: resolveLoose(args.cwd, o) } : {}),
    env: Object.keys(args.env ?? {}),
  };
  const command =
    f.command ??
    (args.command
      ? {
          line: args.command,
          target: o.shellTarget,
          ...(shell.cwd !== undefined ? { cwd: shell.cwd } : {}),
          env: shell.env ?? [],
        }
      : null);
  return {
    toolName: o.toolName,
    classes: o.classes,
    persistence: f.persistence ?? persistenceOf(o.tool?.persistence),
    fileTool: f.fileTool ?? o.tool?.fileTool ?? writesNamedPath,
    notExposed: f.notExposed ?? false,
    audienceRefused: f.audienceRefused ?? false,
    paths,
    command,
    urls: f.urls ?? urls,
    recipient: f.recipient ?? null,
    deleteCount: f.deleteCount ?? null,
    recursiveDelete: f.recursiveDelete ?? (access === 'delete' && args.recursive === true),
    protectedRecord: f.protectedRecord ?? null,
    preauthorisedSend: f.preauthorisedSend ?? false,
    replyInPlace: f.replyInPlace ?? false,
    grantBorrowed: f.grantBorrowed ?? false,
    externalRead: f.externalRead ?? false,
    computerOwnObservationOnly: f.computerOwnObservationOnly ?? false,
    skillFolderWrite: f.skillFolderWrite ?? false,
  };
}
