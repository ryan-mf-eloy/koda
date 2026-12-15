import type { RuleMatcher } from '@koda/contracts/entities/guardrails';
import { describe, expect, it } from 'vitest';
import { classCall, callFacts, OUT, policyContext } from '../testing';
import { evaluate } from './steps';
import type { CompiledRule } from './types';

/** Allow rules cover every part of a call (adv-m3 guardrails #19). */

const opts = { agentId: null, dynamicClasses: false };
const allow = (id: string, matcher: RuleMatcher): CompiledRule => ({
  id,
  effect: 'allow',
  matcher,
  toolName: null,
  appliesUnattended: false,
});
const recipient = { integrationId: 'slack', accountId: 'acc_1', target: 'C1' };

describe('allow rules cover the whole call (adv-m3 guardrails #19)', () => {
  it('a recipient rule does not allow the paths of the same call', () => {
    const rules = [allow('rul_r', { kind: 'recipient', ...recipient })];
    const ctx = policyContext({ rules, knownRecipients: ['C1'] });
    const bare = classCall(['send'], { recipient });
    expect(evaluate(bare, ctx, opts).reasons).toEqual(['rule_allow']);
    const withFile = classCall(['send', 'read'], {
      recipient,
      paths: [{ path: '/srv/other/secret.txt', access: 'read' }],
    });
    expect(evaluate(withFile, ctx, opts).reasons).not.toContain('rule_allow');
  });

  it('a write path rule does not allow a delete, and none is proposed for one', () => {
    const rules = [allow('rul_w', { kind: 'path', glob: `${OUT}/**`, access: 'write' })];
    const del = classCall(['write', 'delete'], {
      fileTool: true,
      paths: [{ path: `${OUT}/a.txt`, access: 'delete' }],
    });
    const out = evaluate(del, policyContext({ rules }), opts);
    expect(out.decision).toBe('ask');
    expect(out.reasons).not.toContain('rule_allow');
    expect(out.proposedRule).toBeNull();
  });

  it('step 5 denies a shell redirection outside the write roots; stream targets are not files', () => {
    const shell = (line: string) =>
      callFacts({
        toolName: 'shell',
        classes: ['execute', 'write'],
        command: { line, target: 'posix' },
      });
    const ctx = policyContext({ mode: 'full-access' });
    expect(evaluate(shell('echo x > /etc/cron.d/x'), ctx, opts)).toMatchObject({
      decision: 'deny',
      reasons: ['outside_scope'],
    });
    expect(evaluate(shell('make 2> /dev/stderr'), ctx, opts).decision).toBe('allow');
  });
});
