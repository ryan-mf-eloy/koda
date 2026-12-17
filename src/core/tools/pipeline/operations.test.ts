import * as z from 'zod';
import { expect, it, vi } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { defineTool } from '../registry/spec';
import { executeOperation } from '../registry/operation';
import { toolHarness } from '../testing/harness';

it('L08 AC 3, 21: a second native owner binds its own availability, account, target and output', async ({
  onTestFinished,
}) => {
  const t = migratedTestDb();
  onTestFinished(() => t.close());
  const accountId = t.ids.next('acc');
  let visible = false;
  let target = 'review-a';
  const effects: string[] = [];
  const spec = defineTool({
    name: 'fixture_review',
    input: z.strictObject({}),
    group: 'forge',
    origin: 'native',
    description: 'Review a temporary item.',
    classes: ['write', 'network'],
    taints: true,
    timeout: { defaultMs: 60000, maxMs: 300000 },
    maxResultTokens: 8000,
    concurrency: 'serial',
    deferred: false,
    view: { kind: 'run', labelKey: 'tool.label.ran', activityKey: 'tool.label.running' },
    available: () => visible,
    async operation() {
      return {
        accountId,
        binding: 'd'.repeat(64),
        target,
        declared: ['write', 'network'],
        facts: {},
        remoteEffect: true,
        async perform(ctx, check, retry) {
          check();
          expect(retry).toBe(false);
          effects.push(ctx.stepId);
          return { output: 'reviewed' };
        },
      };
    },
    execute: executeOperation,
  });
  const h = toolHarness(t, {
    specs: [spec],
    decide: () => ({ decision: 'ask', reasonCodes: ['mode_ask'] }),
  });
  const signal = new AbortController().signal;
  expect((await h.pipeline.run(h.call(spec.name, {}), signal)).errorCode).toBe('tool.unavailable');
  visible = true;
  const request = h.call(spec.name, {});
  const task = h.pipeline.run(request, signal);
  await vi.waitFor(() => expect(h.approvals.raised).toHaveLength(1));
  target = 'review-b';
  h.approvals.answer(h.approvals.raised[0]!.approvalId, 'allow-once');
  expect((await task).errorCode).toBe('code.hash_stale');
  expect(effects).toEqual([]);
  const fresh = h.call(spec.name, {});
  const accepted = h.pipeline.run(fresh, signal);
  await vi.waitFor(() => expect(h.approvals.raised).toHaveLength(2));
  h.approvals.answer(h.approvals.raised[1]!.approvalId, 'allow-once');
  expect(await accepted).toMatchObject({
    status: 'done',
    modelResult: expect.stringContaining('reviewed'),
  });
  expect(effects).toEqual([fresh.stepId]);
  expect(h.row(fresh.stepId)).toMatchObject({
    unknown_class: 1,
    integration_account_id: accountId,
  });
});
