import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toKodaError } from '@koda/contracts/errors';
import type { FeedFrame, KodaClient } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { SCHEMA_HEAD } from '../db/testing';
import { createInProcessClient } from './client';
import { openTestCore } from './testing';

let t: ReturnType<typeof openTestCore>;
let client: KodaClient;
beforeEach(() => {
  t = openTestCore();
  client = createInProcessClient(t.core);
});
afterEach(() => t.close());

async function failure(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    return toKodaError(error);
  }
  throw new Error('expected the call to fail');
}

describe('system procedures', () => {
  it('ping echoes the nonce with the clock time', async () => {
    await expect(client.system.ping({ nonce: 'abc' })).resolves.toEqual({
      ok: true,
      nonce: 'abc',
      at: '2026-01-01T00:00:00.000Z',
    });
  });

  it('info reports versions, data dir and schema head', async () => {
    await expect(client.system.info({})).resolves.toEqual({
      coreVersion: '9.9.9-test',
      contractVersion: CONTRACT_VERSION,
      dataDir: t.dataDir,
      schemaHead: SCHEMA_HEAD,
      platform: 'linux',
      node: '22.0.0',
      safeMode: false,
    });
  });

  it('boot returns hello with the principal from the channel', async () => {
    const { hello } = await client.system.boot({});
    expect(hello).toMatchObject({
      contractVersion: CONTRACT_VERSION,
      coreEpoch: 1,
      changeSeqHead: 0,
      principal: 'local-desktop',
      safeMode: false,
    });
    expect(hello.instanceId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(hello.capabilities).toContain('feed.changes@0.1');
  });

  it('advertises only the procedures it serves, not the stubs (L01 §5.9)', async () => {
    const { hello } = await client.system.boot({});
    expect(hello.capabilities.slice(0, 4)).toEqual([
      'system.ping@0.1',
      'system.info@0.1',
      'system.boot@0.1',
      'feed.changes@0.1',
      // P6: conversations, search and the inbox shell
      'conversations.list@0.2',
      'conversations.get@0.2',
      'conversations.create@0.2',
      'conversations.update@0.2',
      'conversations.markRead@0.2',
      'conversations.markUnread@0.2',
      'conversations.finish@0.2',
      'conversations.archive@0.2',
      'conversations.reopen@0.2',
      'conversations.delete@0.2',
      'search.query@0.2',
      'search.rebuild@0.2',
      'inbox.list@0.2',
      'inbox.counts@0.2',
      'inbox.latest@0.2',
      'inbox.markRead@0.2',
      'inbox.markAllRead@0.2',
      'inbox.snooze@0.2',
      'inbox.unsnooze@0.2',
    ]);
    // The settings module (P5) is composed; the stubs of modules that have not landed are not.
    expect(hello.capabilities).toContain('settings.all@0.2');
    expect(hello.capabilities).not.toContain('agents.list@0.2');
    expect(hello.capabilities).not.toContain('system.health@0.2');
  });

  it('rejects invalid input with rpc.invalid_input, naming the path but not the value (L01 §10.12)', async () => {
    const secret = 'x'.repeat(65);
    const error = await failure(client.system.ping({ nonce: secret }));
    expect(error.code).toBe('rpc.invalid_input');
    expect(error.detail).toContain('nonce');
    expect(JSON.stringify(error.toJSON())).not.toContain(secret);

    const unknownKey = await failure(
      client.system.info({ extra: 1 } as unknown as Record<string, never>),
    );
    expect(unknownKey.code).toBe('rpc.invalid_input');
  });

  it('refuses local-only procedures to remote principals before running them (L01 §10.11)', async () => {
    t.close();
    t = openTestCore({}, undefined, { guards: { scopes: { scopesOf: () => ['read'] } } });
    const device = createInProcessClient(t.core, 'device:dev_01JF0000000000000000000000');
    expect((await failure(device.system.info({}))).code).toBe('rpc.forbidden');
    await expect(device.system.ping({})).resolves.toMatchObject({ ok: true });
    const webhook = createInProcessClient(t.core, 'webhook:aut_01JF0000000000000000000000');
    expect((await failure(webhook.system.ping({}))).code).toBe('rpc.forbidden');
  });
});

describe('feed.changes', () => {
  async function take(iterator: AsyncIterator<FeedFrame>, count: number): Promise<FeedFrame[]> {
    const frames: FeedFrame[] = [];
    while (frames.length < count) {
      const next = await iterator.next();
      if (next.done) break;
      frames.push(next.value);
    }
    return frames;
  }

  it('streams existing items, then new commits, and resumes from a cursor', async () => {
    t.core.settings.set('a', 1, 'system');
    const stream = await client.feed.changes({ after: 0 });
    const [first] = await take(stream, 1);
    expect(first).toEqual({
      type: 'items',
      cursor: 1,
      items: [{ seq: 1, topic: 'settings', entityId: 'a', op: 'upsert' }],
    });

    const pending = take(stream, 1);
    t.core.settings.set('b', 2, 'system');
    expect(await pending).toEqual([
      {
        type: 'items',
        cursor: 2,
        items: [{ seq: 2, topic: 'settings', entityId: 'b', op: 'upsert' }],
      },
    ]);
    await stream.return?.();

    t.core.settings.set('c', 3, 'system');
    const resumed = await client.feed.changes({ after: 2 });
    expect(await take(resumed, 1)).toEqual([
      {
        type: 'items',
        cursor: 3,
        items: [{ seq: 3, topic: 'settings', entityId: 'c', op: 'upsert' }],
      },
    ]);
    await resumed.return?.();
  });

  it('answers resync when the cursor was pruned, then continues from the head', async () => {
    for (const key of ['a', 'b', 'c']) t.core.settings.set(key, 1, 'system');
    t.clock.advance(25 * 60 * 60 * 1000);
    t.core.feed.prune({ keepNewest: 1 });
    const stream = await client.feed.changes({ after: 0 });
    expect(await take(stream, 1)).toEqual([{ type: 'resync', head: 3 }]);
    const pending = take(stream, 1);
    t.core.settings.set('d', 1, 'system');
    expect((await pending)[0]).toMatchObject({ type: 'items', cursor: 4 });
    await stream.return?.();
  });

  it('ends the server generator when the client aborts', async () => {
    const controller = new AbortController();
    const stream = await client.feed.changes({ after: 0 }, { signal: controller.signal });
    const pending = stream.next();
    controller.abort();
    const settled = await pending.catch(() => ({ done: true as const, value: undefined }));
    expect(settled.done).toBe(true);
  });
});
