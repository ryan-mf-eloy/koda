import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { EffectiveMode } from '@koda/contracts/entities/guardrails';
import type { PolicyContext } from '../decide/types';
import { effectiveMode as computeMode, type ModeCap } from '../modes/effective';
import { countEntries } from '../paths/checked-fs';
import { isSensitiveName } from '../paths/patterns';
import { realpathAll } from '../paths/resolve';
import type { ScopeRoots } from '../paths/scope';
import type { RunPolicyFacts } from '../ports';
import type { FirstUseStore } from '../audit/first-use';
import type { RuleStore } from '../rules/store';
import type { TaintStore } from '../taint/store';
import type { PolicyEnvironment } from '../ports';

/**
 * Assembles the `PolicyContext` of one run from its facts and G's stores (L09 §5.1, §5.9). The
 * scope roots are the §5.9 table; the denylist is the built-in list plus the user's extra entries.
 */

export const SCAN_CAP = 10_000;

export interface MachineFacts {
  home: string;
  caseInsensitive: boolean;
  /** Realpathed built-in denylist plus `guardrails.denylistExtra`. */
  denylist(): readonly string[];
  vaultUnlocked(): boolean;
}

export interface ContextDeps {
  machine: MachineFacts;
  env: PolicyEnvironment;
  rules: RuleStore;
  taint: TaintStore;
  firstUse: FirstUseStore;
}

export function modeOf(
  facts: RunPolicyFacts,
  deps: ContextDeps,
): { mode: EffectiveMode; caps: ModeCap[] } {
  const sandbox = deps.env.sandbox(facts.hostId);
  return computeMode({
    conversationMode: facts.conversationMode,
    agentMode: facts.agentMode,
    agentMacValid: facts.agentMacValid,
    unattended: facts.unattended,
    initiatingPrincipal: facts.principal,
    instructionSource: facts.instructionSource,
    delegationCap: facts.delegationCap,
    originModeCap: facts.originModeCap,
    runtimeMax: 'full-access',
    // §5.10: a target without an active sandbox caps at `auto-edit` until it is acknowledged,
    // whatever its switch says and whether or not a sandbox is required there (Windows).
    unacknowledgedUnsandboxed: !sandbox.active && !sandbox.acknowledged,
    reviewPending: deps.env.integrityCapped(),
    anchorUnconfirmed: false,
    vaultUnlocked: deps.machine.vaultUnlocked(),
  });
}

export function scopeOf(facts: RunPolicyFacts, machine: MachineFacts): ScopeRoots {
  const read = [facts.outputDir, ...facts.extraDirs.map((d) => d.path)];
  const write = [
    facts.outputDir,
    ...facts.extraDirs.filter((d) => d.access === 'write').map((d) => d.path),
  ];
  if (facts.worktree) {
    read.push(facts.worktree);
    write.push(facts.worktree);
  }
  if (facts.repoRoot) read.push(facts.repoRoot);
  if (facts.tempDir) {
    read.push(facts.tempDir);
    write.push(facts.tempDir);
  }
  return {
    read,
    write,
    denylist: machine.denylist(),
    cwd: facts.worktree ?? facts.outputDir,
    caseInsensitive: machine.caseInsensitive,
  };
}

/** §5.7.3 glob rule: is there a sensitive-pattern file under `dir` (lstat, capped)? */
export function scanSensitive(dir: string): 'none' | 'found' | 'over_cap' {
  let seen = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop() ?? '';
    let names: string[];
    try {
      names = readdirSync(current);
    } catch {
      continue;
    }
    for (const name of names) {
      if (++seen > SCAN_CAP) return 'over_cap';
      if (isSensitiveName(name)) return 'found';
      const child = join(current, name);
      try {
        if (lstatSync(child).isDirectory() && name !== '.git' && name !== 'node_modules')
          stack.push(child);
      } catch {
        // vanished: skip
      }
    }
  }
  return 'none';
}

export function policyContextFor(
  facts: RunPolicyFacts,
  deps: ContextDeps,
  extra: { grant: PolicyContext['grant'] } = { grant: null },
): { ctx: PolicyContext; caps: ModeCap[] } {
  const { mode, caps } = modeOf(facts, deps);
  const scope = scopeOf(facts, deps.machine);
  const rootRunId = facts.rootRunId;
  const ctx: PolicyContext = {
    killEngaged: deps.env.killEngaged(),
    mode,
    unattended: facts.unattended,
    taint: deps.taint.state(facts.sessionId),
    flags: facts.flags,
    restrictToOutputDir: facts.restrictToOutputDir,
    scope,
    matchEnv: { home: deps.machine.home, caseInsensitive: deps.machine.caseInsensitive },
    outputDir: facts.outputDir,
    storageFull: deps.env.storageFull(facts.agentId, facts.outputDir),
    sandbox: deps.env.sandbox(facts.hostId),
    grant: extra.grant,
    rules: deps.rules.compiled(facts.agentId),
    firstUseRecorded: (tool, cls) => deps.firstUse.recorded(facts.agentId, tool, cls),
    recipientKnown: (r) => deps.firstUse.recipientKnown(facts.agentId, r),
    urlFree: (url) => rootRunId !== null && deps.taint.urlFree(rootRunId, url),
    countEntries,
    sensitiveUnder: scanSensitive,
    // Shell operands are realpathed like file-tool paths (§5.9 step 2; adv-m3 #8).
    realpath: (abs) => realpathAll([abs])[0] ?? abs,
  };
  return { ctx, caps };
}
