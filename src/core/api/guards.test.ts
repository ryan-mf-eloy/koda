import { createHash } from 'node:crypto';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toKodaError } from '@koda/contracts/errors';
import { resolveMeta } from '@koda/contracts/procedure-meta';
import { contract, meta, type ProcedurePath } from '@koda/contracts/rpc';
import { createInProcessClient } from './client';
import { canonicalJson } from './idempotency';
import { createCallInterceptor, type CallInterceptor } from './interceptor';
import { openTestCore } from './testing';

type CallOptions = Parameters<CallInterceptor>[0];
const KEY = '01JF0000000000000000000001';

let t: ReturnType<typeof openTestCore>;
beforeEach(() => {
  t = openTestCore();
});
afterEach(() => t.close());

function procedureAt(path: string): unknown {
  let node: unknown = contract;
  for (const part of path.split('.')) node = (node as Record<string, unknown>)[part];
  return node;
}

/** Calls `path` through the Core's interceptor; `next` stands in for oRPC and the handler. */
function call(
  path: string,
  input: unknown,
  next: () => Promise<unknown> | unknown,
  clientId = 'c1',
) {
  const intercept = createCallInterceptor({
    ...t.core.ports,
    guards: t.core.guards,
    lifecycle: t.core.lifecycle,
  });
  const options = {
    path: path.split('.'),
    procedure: procedureAt(path),
    input,
    context: { principal: 'local-desktop', clientId },
    errors: {},
    signal: undefined,
    lastEventId: undefined,
  } as unknown as CallOptions;
  return intercept({ ...options, next: async () => next() });
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return toKodaError(error);
  }
  throw new Error('expected the call to fail');
}

/** Lets queued promise callbacks run. */
async function settle(rounds = 5): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setImmediate(resolve));
}

function feedRows(): number {
  return t.core.feed.read(0).type === 'items' ? t.core.feed.head() : -1;
}

describe('idempotency (L01 §5.10)', () => {
  it('L01 AC 13: a repeat returns the stored result and changeSeq and writes no second change; another input conflicts and runs nothing', async () => {
    let runs = 0;
    const handler = () => {
      runs += 1;
      const { changeSeq } = t.core.settings.set(`k${runs}`, runs, 'local-desktop');
      return { value: { ok: true }, changeSeq };
    };
    const input = { id: 'agt_01JF0000000000000000000000', idempotencyKey: KEY };
    const first = await call('agents.pause', input, handler);
    const head = feedRows();
    const again = await call('agents.pause', { ...input }, handler);
    expect(again).toEqual(first);
    expect(runs).toBe(1);
    expect(feedRows()).toBe(head);

    const other = { id: 'agt_01JF0000000000000000000009', idempotencyKey: KEY };
    expect((await failure(call('agents.pause', other, handler))).code).toBe('idempotency.conflict');
    expect((await failure(call('agents.resume', input, handler))).code).toBe(
      'idempotency.conflict',
    );
    expect(runs).toBe(1);
    expect(feedRows()).toBe(head);
  });

  it('writes the row in the command transaction: a failure after the commit leaves it pending and a repeat conflicts, never running twice', async () => {
    let runs = 0;
    const input = { id: 'agt_01JF0000000000000000000000', idempotencyKey: KEY };
    const pending = () =>
      t.core.db.conn.prepare('select result from idempotency_keys where key = ?').pluck().get(KEY);
    const committedThenFailed = () => {
      runs += 1;
      t.core.settings.set('k', runs, 'local-desktop');
      // The row was written in that transaction, before the handler returned.
      expect(pending()).toBe(JSON.stringify({ $koda: 'pending' }));
      throw new Error('boom after commit');
    };
    await failure(call('agents.pause', input, committedThenFailed));
    expect(pending()).toBe(JSON.stringify({ $koda: 'pending' }));
    const repeat = await failure(call('agents.pause', input, committedThenFailed));
    expect(repeat.code).toBe('idempotency.conflict');
    expect(runs).toBe(1);
  });

  it('a write rolled back by the command leaves no row (the hook runs only before a commit)', async () => {
    const input = { id: 'agt_01JF0000000000000000000000', idempotencyKey: KEY };
    await failure(
      call('agents.pause', input, () =>
        t.core.db.write(() => {
          throw new Error('rolled back');
        }),
      ),
    );
    expect(t.core.db.conn.prepare('select count(*) from idempotency_keys').pluck().get()).toBe(0);
  });

  it('onboarding.createTeam owns its key: the store is not used (L10 §5.10)', async () => {
    let runs = 0;
    const input = { starters: [{ id: 'lead', name: 'Nova', role: 'Lead' }], idempotencyKey: KEY };
    const handler = () => {
      runs += 1;
      return { value: [], changeSeq: 0 };
    };
    await call('onboarding.createTeam', input, handler);
    await call('onboarding.createTeam', { ...input, starters: [] }, handler);
    expect(runs).toBe(2);
    expect(t.core.db.conn.prepare('select count(*) from idempotency_keys').pluck().get()).toBe(0);
  });

  it('runs a command whose first attempt failed again, and waits for a call in flight', async () => {
    let runs = 0;
    const input = { id: 'agt_01JF0000000000000000000000', idempotencyKey: KEY };
    await failure(
      call('agents.pause', input, () => {
        runs += 1;
        throw new Error('boom');
      }),
    );
    let release: (v: unknown) => void = () => undefined;
    const gate = new Promise((resolve) => (release = resolve));
    const slow = call('agents.pause', input, () => {
      runs += 1;
      return gate;
    });
    const repeat = call('agents.pause', input, () => {
      runs += 1;
      return { value: { ok: true }, changeSeq: 99 };
    });
    await Promise.resolve();
    release({ value: { ok: true }, changeSeq: 7 });
    expect(await slow).toEqual({ value: { ok: true }, changeSeq: 7 });
    expect(await repeat).toEqual({ value: { ok: true }, changeSeq: 7 });
    expect(runs).toBe(2);
  });

  it('a keyed command that hits its deadline keeps the key until its handler settles: a late commit is never run twice', async () => {
    let runs = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const input = { id: 'agt_01JF0000000000000000000000', idempotencyKey: KEY };
    const late = async () => {
      runs += 1;
      await gate;
      const { changeSeq } = t.core.settings.set('k', runs, 'local-desktop');
      return { value: { ok: true }, changeSeq };
    };
    const first = failure(call('agents.pause', input, late));
    await settle();
    t.clock.advance(60_000);
    expect((await first).code).toBe('rpc.timeout');
    // The client retries with the same key while the orphaned handler still runs.
    const repeat = call('agents.pause', { ...input }, late);
    await settle();
    expect(runs).toBe(1);
    release();
    expect(await repeat).toEqual({ value: { ok: true }, changeSeq: t.core.feed.head() });
    expect(runs).toBe(1);
  });

  it('a timed-out keyed command whose handler commits and then fails leaves the key pending: a repeat conflicts', async () => {
    let runs = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const input = { id: 'agt_01JF0000000000000000000000', idempotencyKey: KEY };
    const late = async () => {
      runs += 1;
      await gate;
      t.core.settings.set('k', runs, 'local-desktop');
      throw new Error('failed after its commit');
    };
    const first = failure(call('agents.pause', input, late));
    await settle();
    t.clock.advance(60_000);
    expect((await first).code).toBe('rpc.timeout');
    release();
    await settle();
    const repeat = await failure(call('agents.pause', input, late));
    expect(repeat.code).toBe('idempotency.conflict');
    expect(runs).toBe(1);
  });

  it('matches a row of an earlier boot on key, principal and procedure alone (R92)', async () => {
    const input = { id: 'agt_01JF0000000000000000000000', idempotencyKey: KEY };
    await call('agents.pause', input, () => ({ value: { ok: true }, changeSeq: 3 }));
    const first = t;
    first.core.close();
    t = openTestCore({}, first.dataDir, { clockStart: first.clock.now() + 60_000 });
    // The new boot has a new HMAC key: the input hash cannot be compared, the stored result returns.
    const result = await call('agents.pause', input, () => ({ value: { ok: true }, changeSeq: 4 }));
    expect(result).toEqual({ value: { ok: true }, changeSeq: 3 });
    expect(
      (await failure(call('agents.resume', input, () => ({ value: { ok: true }, changeSeq: 5 }))))
        .code,
    ).toBe('idempotency.conflict');
    t.core.close();
    t = first; // its close() removes the temp dir
  });

  it('expires keys after 24 h', async () => {
    const input = { id: 'agt_01JF0000000000000000000000', idempotencyKey: KEY };
    await call('agents.pause', input, () => ({ value: { ok: true }, changeSeq: 1 }));
    t.clock.advance(24 * 60 * 60 * 1_000 + 1);
    const result = await call('agents.resume', input, () => ({
      value: { ok: true },
      changeSeq: 2,
    }));
    expect(result).toEqual({ value: { ok: true }, changeSeq: 2 });
  });
});

describe('sensitive procedures are never stored (L01 §5.10, R92)', () => {
  const SENSITIVE = Object.keys(meta).filter(
    (path) => resolveMeta(meta[path as ProcedurePath]).sensitive,
  );
  const CANARY = 'canary-correct-horse-battery-staple-1234567890';
  const FIXTURES: Record<string, Record<string, unknown>> = {
    'secrets.reveal': { secretId: 'sec_01JF0000000000000000000000' },
    'vault.setup': { passphrase: CANARY },
    'vault.unlock': { passphrase: CANARY },
    'vault.setRecoveryPassphrase': { passphrase: CANARY },
    'secrets.submitRequested': { formId: 'sfm_01JF0000000000000000000000', value: CANARY },
  };

  it('L01 AC 32: secrets.reveal, vault.setup, vault.unlock, vault.setRecoveryPassphrase and secrets.submitRequested leave no idempotency row, no value and no input hash in the database', async () => {
    for (const path of Object.keys(FIXTURES)) expect(SENSITIVE).toContain(path);
    let runs = 0;
    for (const path of SENSITIVE) {
      const input = { ...(FIXTURES[path] ?? {}), idempotencyKey: KEY };
      const result = { value: { value: CANARY }, changeSeq: 0 };
      await call(path, input, () => {
        runs += 1;
        return result;
      });
    }
    // Repeated with the same key, a sensitive command runs again (idempotent by itself).
    await call('vault.unlock', { passphrase: CANARY, idempotencyKey: KEY }, () => {
      runs += 1;
      return { value: { ok: true }, changeSeq: 0 };
    });
    expect(runs).toBe(SENSITIVE.length + 1);

    const db = new Database(join(t.dataDir, 'koda.db'), { readonly: true });
    try {
      expect(db.prepare('select count(*) from idempotency_keys').pluck().get()).toBe(0);
      const needles = [CANARY];
      for (const path of Object.keys(FIXTURES)) {
        const input = FIXTURES[path] ?? {};
        needles.push(createHash('sha256').update(canonicalJson(input)).digest('hex'));
      }
      const tables = db
        .prepare("select name from sqlite_master where type = 'table'")
        .pluck()
        .all() as string[];
      for (const table of tables) {
        const dump = JSON.stringify(db.prepare(`select * from "${table}"`).all());
        for (const needle of needles) expect(dump).not.toContain(needle);
      }
    } finally {
      db.close();
    }
  });
});

describe('rate limit and size (L01 §5.10)', () => {
  it('L01 AC 34: 401 calls in one burst from local-desktop get rpc.rate_limited with retryAfterMs', async () => {
    const client = createInProcessClient(t.core);
    for (let i = 0; i < 400; i++) await client.system.ping({});
    const error = await failure(client.system.ping({}));
    expect(error.code).toBe('rpc.rate_limited');
    expect(error.retryable).toBe(true);
    expect(error.messageRef.params?.['retryAfterMs']).toBeGreaterThan(0);
    t.clock.advance(5);
    await expect(client.system.ping({})).resolves.toMatchObject({ ok: true });
    // Another client has its own bucket.
    await expect(
      createInProcessClient(t.core, 'local-desktop', 'c2').system.ping({}),
    ).resolves.toMatchObject({ ok: true });
  });

  it('L01 AC 34: a 17 MiB message fails rpc.payload_too_large', async () => {
    const client = createInProcessClient(t.core);
    const nonce = 'x'.repeat(17 * 1024 * 1024);
    expect((await failure(client.system.ping({ nonce }))).code).toBe('rpc.payload_too_large');
  });
});

describe('draining gate (L01 §4.2)', () => {
  it('refuses commands with core.shutting_down while draining, except allowedWhileDraining ones', async () => {
    t.core.lifecycle.ready();
    t.core.lifecycle.drain();
    const handler = () => ({ value: { ok: true }, changeSeq: 0 });
    const error = await failure(
      call('agents.pause', { id: 'agt_01JF0000000000000000000000' }, handler),
    );
    expect(error).toMatchObject({ code: 'core.shutting_down', retryable: true });
    await expect(
      call('streams.cancel', { streamId: 'stream-0001' }, handler),
    ).resolves.toMatchObject({ value: { ok: true } });
    await expect(call('system.health', {}, () => ({ state: 'draining' }))).resolves.toBeTruthy();
  });
});

describe('input validation (L01 §5.10)', () => {
  it('L01 AC 12: an unknown key is rpc.invalid_input; the log line names the issue path and holds no value', async () => {
    const client = createInProcessClient(t.core);
    const value = 'value-that-must-not-be-logged';
    const error = await failure(
      client.system.hello({
        contractVersion: '0.2.0',
        client: { kind: 'desktop', version: '1' },
        sneaky: value,
      } as never),
    );
    expect(error.code).toBe('rpc.invalid_input');
    expect(error.detail).toContain('sneaky');
    const lines = t.sink.records.filter((r) => r.msg === 'rpc call');
    expect(lines.at(-1)).toMatchObject({ procedure: 'system.hello', code: 'rpc.invalid_input' });
    expect(JSON.stringify(t.sink.records)).not.toContain(value);
    expect(JSON.stringify(error.toJSON())).not.toContain(value);
  });

  it('caps client-chosen key names: each path segment at 64 characters, at most 20 paths', async () => {
    const client = createInProcessClient(t.core);
    const long = `k${'x'.repeat(200)}`;
    const extra = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${long}${i}`, 1]));
    const error = await failure(
      client.system.hello({
        contractVersion: '0.2.0',
        client: { kind: 'desktop', version: '1' },
        ...extra,
      } as never),
    );
    expect(error.code).toBe('rpc.invalid_input');
    expect(error.detail).not.toContain('x'.repeat(64));
    expect(error.detail).toContain('(+10 more)');
    const logged = t.sink.records.filter((r) => r.msg === 'rpc call').at(-1);
    expect(String(logged?.['issues']).length).toBeLessThan(20 * 70 + 40);
  });

  it('a sensitive procedure reports only the number of issues, never a key name', async () => {
    const client = createInProcessClient(t.core);
    const pasted = 'sk-pasted-into-a-key-name-0123456789';
    const error = await failure(client.vault.unlock({ passphrase: 'p', [pasted]: true } as never));
    expect(error).toMatchObject({ code: 'rpc.invalid_input', detail: 'invalid: 1 issue(s)' });
    expect(JSON.stringify(error.toJSON())).not.toContain('pasted');
    expect(JSON.stringify(t.sink.records)).not.toContain('pasted');
  });
});
