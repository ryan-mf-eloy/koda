import * as z from 'zod';
import type { ToolClass } from '@koda/contracts/entities/tool';
import type { ShellTarget } from '../argv/types';
import type { CallFacts, PathTarget } from '../decide/types';
import { resolvePath } from '../paths/resolve';
import type { DecisionFacts } from '../ports';

/**
 * Builds the `CallFacts` of a call from its canonical args (validated here: they come from a
 * model) and the facts the pipeline already resolved. Recognised args: `path`/`paths`/`from`/`to`
 * (file targets), `command` (a shell line), `url`/`urls`. Every absent fact takes its safe default.
 */

const ArgsSchema = z
  .object({
    path: z.string().max(4_096).optional(),
    paths: z.array(z.string().max(4_096)).max(100).optional(),
    from: z.string().max(4_096).optional(),
    to: z.string().max(4_096).optional(),
    command: z.string().max(65_536).optional(),
    url: z.string().max(8_192).optional(),
    urls: z.array(z.string().max(8_192)).max(100).optional(),
  })
  .loose();

export interface DeriveOptions {
  toolName: string;
  classes: readonly ToolClass[];
  args: Readonly<Record<string, unknown>>;
  facts: DecisionFacts | undefined;
  cwd: string;
  shellTarget: ShellTarget;
}

function accessOf(classes: readonly ToolClass[]): PathTarget['access'] {
  if (classes.includes('delete')) return 'delete';
  return classes.includes('write') ? 'write' : 'read';
}

function resolveLoose(text: string, cwd: string, flavour: ShellTarget): string {
  try {
    return resolvePath(text, { cwd, flavour });
  } catch {
    // The pipeline's own §5.9 check fails the call; the policy still sees a lexical path.
    return text.startsWith('/') || /^[A-Za-z]:/.test(text) ? text : `${cwd}/${text}`;
  }
}

export function deriveCallFacts(o: DeriveOptions): CallFacts {
  const parsed = ArgsSchema.safeParse(o.args);
  const args = parsed.success ? parsed.data : {};
  const access = accessOf(o.classes);
  const derivedPaths: PathTarget[] = [];
  const add = (text: string | undefined, a: PathTarget['access']) => {
    if (text) derivedPaths.push({ path: resolveLoose(text, o.cwd, o.shellTarget), access: a });
  };
  add(args.path, access);
  for (const p of args.paths ?? []) add(p, access);
  add(args.from, o.classes.includes('write') ? 'delete' : 'read');
  add(args.to, 'write');
  const urls = [...(args.url ? [args.url] : []), ...(args.urls ?? [])];
  const f = o.facts ?? {};
  return {
    toolName: o.toolName,
    classes: o.classes,
    persistence: f.persistence ?? null,
    fileTool: f.fileTool ?? false,
    notExposed: f.notExposed ?? false,
    audienceRefused: f.audienceRefused ?? false,
    paths: f.paths ?? derivedPaths,
    command: f.command ?? (args.command ? { line: args.command, target: o.shellTarget } : null),
    urls: f.urls ?? urls,
    recipient: f.recipient ?? null,
    deleteCount: f.deleteCount ?? null,
    recursiveDelete: f.recursiveDelete ?? false,
    protectedRecord: f.protectedRecord ?? null,
    preauthorisedSend: f.preauthorisedSend ?? false,
    replyInPlace: f.replyInPlace ?? false,
    grantBorrowed: f.grantBorrowed ?? false,
    externalRead: f.externalRead ?? false,
    computerOwnObservationOnly: f.computerOwnObservationOnly ?? false,
    skillFolderWrite: f.skillFolderWrite ?? false,
  };
}
