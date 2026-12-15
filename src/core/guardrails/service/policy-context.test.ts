import { describe, expect, it } from 'vitest';
import { evaluate } from '../decide/steps';
import type { CompiledRule } from '../decide/types';
import { callFacts, FakeEnvironment, policyContext, runFacts } from '../testing';
import { modeOf, type ContextDeps } from './policy-context';

/**
 * The §5.10 acknowledgement cap (adv-m3 guardrails #5): a target without an active sandbox is
 * capped at `auto-edit` until it is acknowledged, keyed on `ack_at` and not on the switch, and
 * whether or not a sandbox is required there (the local Windows target).
 */

function depsWith(sandbox: FakeEnvironment['sandboxFacts']): ContextDeps {
  const env = new FakeEnvironment();
  env.sandboxFacts = sandbox;
  return {
    env,
    machine: {
      home: '/home/u',
      caseInsensitive: false,
      denylist: () => [],
      vaultUnlocked: () => true,
    },
  } as unknown as ContextDeps;
}

const full = runFacts({ conversationMode: 'full-access', agentMode: 'full-access' });

describe('unsandboxed target cap (L09 §5.1, §5.10; adv-m3 guardrails #5)', () => {
  it('win32 local target: unsandboxed by default, capped at auto-edit until acknowledged', () => {
    const win = { required: false, active: false, allowUnsandboxed: true };
    expect(modeOf(full, depsWith({ ...win, acknowledged: false })).mode).toBe('auto-edit');
    expect(modeOf(full, depsWith({ ...win, acknowledged: true })).mode).toBe('full-access');
  });

  it('the switch alone does not lift the cap; an active sandbox needs no acknowledgement', () => {
    const linux = { required: true, active: false, allowUnsandboxed: true, acknowledged: false };
    expect(modeOf(full, depsWith(linux)).mode).toBe('auto-edit');
    const active = { required: true, active: true, allowUnsandboxed: false, acknowledged: false };
    expect(modeOf(full, depsWith(active)).mode).toBe('full-access');
  });

  it('step 22: an applies_unattended rule is not applied on an unacknowledged unsandboxed target', () => {
    const rule: CompiledRule = {
      id: 'rul_npm',
      effect: 'allow',
      matcher: { kind: 'command', program: 'npm', args: ['test'], rest: 'any' },
      toolName: null,
      appliesUnattended: true,
    };
    const call = callFacts({
      toolName: 'shell',
      classes: ['execute'],
      command: { line: 'npm test', target: 'win32' },
    });
    const opts = { agentId: null, dynamicClasses: true };
    const ctx = (acknowledged: boolean) =>
      policyContext({
        mode: 'auto-edit',
        unattended: true,
        rules: [rule],
        sandbox: { required: false, active: false, allowUnsandboxed: true, acknowledged },
      });
    expect(evaluate(call, ctx(false), opts).reasons).toContain('unattended_sensitive');
    expect(evaluate(call, ctx(true), opts).reasons).not.toContain('unattended_sensitive');
  });
});
