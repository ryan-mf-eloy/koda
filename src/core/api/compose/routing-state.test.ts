import { afterAll, onTestFinished, beforeAll, describe, expect, it } from 'vitest';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
} from '../../../../test/fake-provider-http';
import { openChatTest } from '../testing';

let server: FakeProviderServer;
beforeAll(async () => {
  server = await startFakeProviderServer([...defaultRoutes]);
});
afterAll(() => server.close());

const open = (turns: object[]) => openChatTest(server.url, turns, onTestFinished);
type Chat = Awaited<ReturnType<typeof open>>;
const response = { stream: [{ text: 'complete' }], usage: { input: 20, output: 3 } };
const billing = { error: { kind: 'billing' } };

function events(h: Chat, runId: string, type: string) {
  const payloads = h.db
    .prepare('select payload from session_events where run_id = ? and type = ? order by seq')
    .pluck()
    .all(runId, type) as string[];
  return payloads.map((p) => JSON.parse(p) as unknown);
}

function notices(h: Chat, runId: string) {
  return h.db
    .prepare(
      "select json_extract(notice, '$.key') from messages where run_id = ? and author_kind = 'system' order by ord",
    )
    .pluck()
    .all(runId);
}

describe('runtime route state', () => {
  it('AC 8: a changed fallback profile adjusts the step, announces it once per session, and retains the agent choice', async () => {
    const h = await open([billing, billing]);
    const next = await h.local('Lower effort', [response, response]);
    await h.agentFallback(next.modelId);
    const saved = h.db.prepare('select effort from agents where id=?').pluck().get(h.agent.id);
    const effective = saved === 'low' ? 'high' : 'low';
    // A primary without reasoning support does not produce a rounding notice.
    h.write((tx) =>
      tx.conn
        .prepare(
          `update models set profile_json = json_set(profile_json, '$.efforts',json_array(),'$.defaultEffort',null)
      where id=?`,
        )
        .run(h.primary.modelId),
    );
    h.write((tx) =>
      tx.conn
        .prepare(
          `update models set profile_json = json_set(profile_json, '$.efforts',json_array(?),'$.defaultEffort',?)
      where id=?`,
        )
        .run(effective, effective, next.modelId),
    );
    for (const i of [0, 1]) {
      const run = await h.send();
      await expect.poll(() => h.row(run)).toMatchObject({ status: 'completed' });
      const step = h.db
        .prepare(
          "select effective_effort from steps where run_id=? and kind='model' order by ord desc limit 1",
        )
        .pluck()
        .get(run);
      expect(step).toBe(effective);
      expect(events(h, run, 'model.effort_adjusted')).toEqual(
        i === 0 ? [{ modelId: next.modelId, from: saved, to: effective }] : [],
      );
      expect(
        notices(h, run).filter((key) => key === 'run.notice.model_effort_adjusted'),
      ).toHaveLength(i === 0 ? 1 : 0);
    }
    expect(h.db.prepare('select effort from agents where id=?').pluck().get(h.agent.id)).toBe(
      saved,
    );
  });

  it('AC 26: an authorised hop cannot be retried after its consent is revoked during backoff', async () => {
    const h = await open([billing]);
    const next = await h.local('Another', [
      { error: { kind: 'rate_limit', retryAfterS: 2 } },
      response,
    ]);
    await h.client.providers.setFallback({
      modelId: next.modelId,
      enabled: true,
      allowCrossing: true,
    });
    const run = await h.send();
    await expect.poll(() => h.ledger(run).length).toBe(2);
    await h.client.providers.setFallback({
      modelId: next.modelId,
      enabled: true,
      allowCrossing: false,
    });
    h.clock.advance(2_000);
    await expect
      .poll(() => h.row(run))
      .toMatchObject({ status: 'failed', error_code: 'model.unavailable' });
    expect(events(h, run, 'model.fallback_blocked')).toEqual([
      { to: next.modelId, reason: 'crossing' },
    ]);
    expect(h.ledger(run)).toHaveLength(2);
    expect(
      (await h.client.test.fakeModel.calls({ connectionId: next.providerId })).calls,
    ).toHaveLength(1);
  });
});
