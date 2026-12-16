import { afterAll, onTestFinished, beforeAll, describe, expect, it } from 'vitest';
import { setImmediate as tick } from 'node:timers/promises';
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

const response = { stream: [{ text: 'complete' }], usage: { input: 20, output: 3 } };

const dropped = {
  stream: [{ abortAfterChunks: 3 }, { text: 'partial '.repeat(2_500), chunkSize: 6_000 }],
};

describe('native chat recovery after a broken stream', () => {
  it('L04 AC 42: three chunks are discarded before retry, including closed blocks, with a notice and a separate estimate', async () => {
    const h = await open([dropped, { ...response, usage: 'omit' }]);
    const run = await h.send();
    await expect.poll(() => h.ledger(run).length).toBe(1);
    h.clock.advance(1_000);
    await tick();
    expect(h.row(run)).toMatchObject({ status: 'completed' });
    const reply = h.db
      .prepare("select text, blocks from messages where run_id = ? and author_kind = 'agent'")
      .get(run);
    expect(reply).toEqual({
      text: 'complete',
      blocks: JSON.stringify(response.stream.map(({ text }) => ({ type: 'text', markdown: text }))),
    });
    const notices = h.db
      .prepare(
        "select json_extract(notice, '$.key') from messages where run_id = ? and author_kind = 'system'",
      )
      .pluck()
      .all(run);
    expect(notices).toEqual(['run.notice.model_effort_adjusted', 'run.notice.model_retry']);
    const attempts = h.db
      .prepare(
        'select idempotency_key, input_tokens, output_tokens, estimated from usage_events where run_id = ? order by rowid',
      )
      .all(run) as {
      idempotency_key: string;
      input_tokens: number;
      output_tokens: number;
      estimated: number;
    }[];
    expect(attempts).toHaveLength(2);
    expect(attempts.map((a) => a.idempotency_key.split(':')[2])).toEqual(['0', '1']);
    expect(attempts.map((a) => a.estimated)).toEqual([1, 1]);
    expect(attempts[0]?.input_tokens).toBeGreaterThan(0);
    expect(attempts[0]?.input_tokens).toEqual(attempts[1]?.input_tokens);
    expect(attempts[0]?.output_tokens).toBeGreaterThan(1_000);
    expect(attempts[1]?.output_tokens).toBe(1);
  });

  it('L04 AC 42: failed attempts cannot dispatch tools and the final estimate excludes discarded output', async () => {
    const h = await open([
      { stream: [{ toolCall: { name: 'ask_user', args: {} } }, ...dropped.stream] },
      { stream: [{ abortAfterChunks: 1 }, { text: 'short' }] },
    ]);
    await h.client.settings.set({ key: 'providers.maxRetries', value: 1 });
    const run = await h.send();
    await expect.poll(() => h.ledger(run).length).toBe(1);
    h.clock.advance(1_000);
    await tick();
    expect(h.ledger(run)).toHaveLength(2);
    expect(h.ledger(run)[1]).toMatchObject({ estimated: 1, output_tokens: 1 });
    expect(h.db.prepare('select count(*) from tool_calls where run_id = ?').pluck().get(run)).toBe(
      0,
    );
    expect(h.row(run)).toMatchObject({ status: 'held', hold_reason: 'offline' });
  });
});
