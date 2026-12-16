import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { createMockCore, fixtureId } from '..';
import { seededModelId } from '../providers-seed';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('L21 AC 6: a subscription fixture reports the equivalent at each call, never a billed amount', async () => {
  const core = createMockCore({ params: new URLSearchParams('live=off') });
  onTestFinished(() => core.dispose());
  const { client } = core;
  const conversationId = fixtureId('cnv', 'dm-nova');
  const modelId = seededModelId('anthropic', 'claude-opus-5-5');
  const send = async (input: number) => {
    await client.providers.setPriceOverride({
      catalogueKey: 'anthropic/claude-opus-5-5',
      rule: { currency: 'USD', base: { input, output: 5_000_000 } },
    });
    const {
      value: { runId },
    } = await client.sessions.send({
      conversationId,
      text: 'fixture:textReply',
      uploadIds: [],
      delivery: 'queue',
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await client.runs.get({ id: runId })).toMatchObject({ state: 'completed', modelId });
    return client.usage.today({});
  };
  // The text fixture reports 120 input and 8 output tokens per call.
  expect.soft(await send(1_000_000)).toMatchObject({
    requests: 1,
    tokens: 128,
    equivalentMicro: 160,
    billedMicro: 0,
    unpricedRequests: 0,
    topModels: [{ modelId, equivalentMicro: 160, billedMicro: 0 }],
  });
  expect(await send(2_000_000)).toMatchObject({
    requests: 2,
    tokens: 256,
    equivalentMicro: 440,
    billedMicro: 0,
    unpricedRequests: 0,
    topModels: [{ modelId, equivalentMicro: 440, billedMicro: 0 }],
  });
});
