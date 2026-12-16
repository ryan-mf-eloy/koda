import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { explain } from './decisions';
import { createMockCore, fixtureId, type MockCore } from '.';

describe('mock policy writes', () => {
  let mock: MockCore;
  beforeEach(() => {
    vi.useFakeTimers();
    mock = createMockCore({ params: new URLSearchParams('live=off') });
  });
  afterEach(() => {
    mock.dispose();
    vi.useRealTimers();
  });

  it.each(['file', 'directory'] as const)(
    'L09 §5.7.1: literal %s rules use exact path boundaries and access',
    async (scope) => {
      const path = '/home/you/work?space/a*';
      const matcher = { kind: 'literal_path', access: 'write', path, scope } as const;
      const { value } = await mock.client.guardrails.createRule({
        rule: { effect: 'allow', matcher },
      });
      expect(value.preview).toEqual({
        key: 'guardrails.rule.preview.' + scope,
        params: { path, access: 'write' },
      });
      const match = (target: string, name = 'write_file') =>
        explain(mock.state, { agentId: 'agent', name, args: { path: target } }, false).ruleId;
      expect(match(path)).toBe(value.id);
      expect(match(path + '/child')).toBe(scope === 'directory' ? value.id : undefined);
      expect(match(path + '-other')).toBeUndefined();
      expect(match('/home/you/work1space/abc')).toBeUndefined();
      expect(match(path, 'delete_path')).toBeUndefined();
      await expect(
        mock.client.guardrails.createRule({
          rule: { effect: 'allow', matcher: { ...matcher, path: '/home' } },
        }),
      ).rejects.toMatchObject({ code: 'rule.too_broad' });
    },
  );

  it('L01 §5.10: a retry replays the original state after newer writes', async () => {
    const { guardrails } = mock.client;
    const params = { reviewed: true, idempotencyKey: '01JM0CK00000000000000000B1' } as const;
    const initial = await guardrails.reviewIntegrity(params);
    await guardrails.setLimits({ identicalCalls: 2 });
    expect((await guardrails.state({})).limits.identicalCalls).toBe(2);
    expect(await guardrails.reviewIntegrity(params)).toEqual(initial);
  });

  it('L09 §5.8: a refused rule write leaves the original request answerable', async () => {
    const { guardrails, approvals, sessions, runs } = mock.client;
    for (let i = 0; i < 500; i++)
      await guardrails.createRule({
        rule: { effect: 'ask', matcher: { kind: 'host', host: `fixture-${i}.test` } },
      });
    const {
      value: { runId },
    } = await sessions.send({
      conversationId: fixtureId('cnv', 'dm-nova'),
      text: 'fixture:writeNeedsApproval',
      uploadIds: [],
      delivery: 'queue',
    });
    await vi.advanceTimersByTimeAsync(10_000);
    const [approval] = (await approvals.list({ state: 'pending' })).items;
    if (!approval) throw new Error('missing approval');
    const approvalId = approval.id;
    await expect(approvals.answer({ approvalId, answer: 'always-allow' })).rejects.toMatchObject({
      code: 'rule.limit_reached',
    });
    expect((await approvals.get({ approvalId })).state).toBe('pending');
    await approvals.answer({ approvalId, answer: 'allow-once' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await runs.get({ id: runId })).state).toBe('completed');
  });
});
