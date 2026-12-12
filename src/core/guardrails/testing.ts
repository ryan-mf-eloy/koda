import type { ToolClass } from '@koda/contracts/entities/tool';
import type { CallFacts, PolicyContext } from './decide/types';

/**
 * Test builders and fakes of the guardrails module (package G). Test-only: not exported from
 * `index.ts`. Paths are POSIX strings under a fixed fake home; nothing here touches the disk.
 */

export const HOME = '/home/u';
export const OUT = '/home/u/Koda/agents/ada';
export const WORKTREE = '/home/u/src/app';
export const DATA_DIR = '/home/u/.config/Koda';

export function callFacts(overrides: Partial<CallFacts> = {}): CallFacts {
  return {
    toolName: 'fixture_tool',
    classes: [],
    persistence: null,
    fileTool: false,
    notExposed: false,
    audienceRefused: false,
    paths: [],
    command: null,
    urls: [],
    recipient: null,
    deleteCount: null,
    recursiveDelete: false,
    protectedRecord: null,
    preauthorisedSend: false,
    replyInPlace: false,
    grantBorrowed: false,
    externalRead: false,
    computerOwnObservationOnly: false,
    skillFolderWrite: false,
    ...overrides,
  };
}

/** A call with the given classes and, for file classes, a target inside the output folder. */
export function classCall(
  classes: readonly ToolClass[],
  overrides: Partial<CallFacts> = {},
): CallFacts {
  return callFacts({ toolName: `fixture_${classes.join('_') || 'inert'}`, classes, ...overrides });
}

export interface ContextOverrides extends Partial<PolicyContext> {
  firstUse?: boolean;
  knownRecipients?: readonly string[];
  freeUrls?: readonly string[];
  entries?: Readonly<Record<string, number>>;
  sensitiveDirs?: readonly string[];
}

export function policyContext(overrides: ContextOverrides = {}): PolicyContext {
  const { firstUse, knownRecipients, freeUrls, entries, sensitiveDirs, ...rest } = overrides;
  return {
    killEngaged: false,
    mode: 'ask',
    unattended: false,
    taint: 'clean',
    flags: { send: true, spend: true, delete: true, publish: true },
    restrictToOutputDir: true,
    scope: {
      read: [OUT, WORKTREE],
      write: [OUT, WORKTREE],
      denylist: [DATA_DIR, `${HOME}/.ssh`, `${HOME}/.vault-token`, `${HOME}/.zsh_history`],
      cwd: OUT,
      caseInsensitive: false,
    },
    matchEnv: { home: HOME, caseInsensitive: false },
    outputDir: OUT,
    storageFull: false,
    sandbox: { required: true, active: true, allowUnsandboxed: false },
    grant: null,
    rules: [],
    firstUseRecorded: () => firstUse ?? true,
    recipientKnown: (r) => (knownRecipients ?? []).includes(r.target),
    urlFree: (url) => (freeUrls ?? []).includes(url),
    countEntries: (path, limit) => Math.min(entries?.[path] ?? 0, limit),
    sensitiveUnder: (path) =>
      (sensitiveDirs ?? []).some(
        (d) => d === path || path.startsWith(`${d}/`) || d.startsWith(`${path}/`),
      )
        ? 'found'
        : 'none',
    ...rest,
  };
}
