import { afterEach, describe, expect, it } from 'vitest';
import { tempDir } from '../../kernel/testing';
import {
  createInProcessClient,
  fakeHostBridge,
  fakeOsUser,
  openTestCore,
  testKeyWrapper,
} from '../testing';

/**
 * adv-m3 tools #2 over a composed Core: each consumer of a covered table reads it through M's
 * verification (MAC and the version this process verified or signed), so a row changed in the
 * database after unlock — by any process that can open `koda.db` — is not honoured. The module
 * level cases (every table, replay and in-place) are in `secrets/row-mac/fresh.test.ts`.
 */

let t: ReturnType<typeof openTestCore> | undefined;
let home: ReturnType<typeof tempDir> | undefined;
let data: ReturnType<typeof tempDir> | undefined;
afterEach(() => {
  t?.close();
  home?.cleanup();
  data?.cleanup();
  t = undefined;
  home = undefined;
  data = undefined;
});

const PASS = 'covered rows pass phrase';

/** A Core on a kept data dir; `unlock: false` on a reopen leaves the vault locked. */
async function open(options: { unlock?: boolean; setup?: boolean } = {}) {
  home ??= tempDir('koda-covered-home-');
  const first = data === undefined;
  data ??= tempDir('koda-covered-data-');
  t = openTestCore({}, data.path, {
    ports: {
      hostBridge: fakeHostBridge({
        'os.confirm': () => ({ confirmed: true }),
        'vault.anchorRead': () => ({ unsupported: true }),
      }),
      ...(options.setup === false ? {} : { keyWrapper: testKeyWrapper() }),
      osUser: fakeOsUser({ homeDir: home.path }),
    },
  });
  const client = createInProcessClient(t.core);
  if (options.setup === false) {
    await client.vault.status({});
    return client;
  }
  if (!first) {
    if (options.unlock !== false) await client.vault.unlock({ passphrase: PASS });
    return client;
  }
  await client.vault.setup({ method: 'passphrase', passphrase: PASS });
  // The first load (reset case) signs every sealed row.
  await expect
    .poll(() => db().conn.prepare('select mac from guardrail_state').pluck().get())
    .toMatch(/^vk_/);
  return client;
}

function db() {
  if (!t) throw new Error('no core');
  return t.core.db;
}

/** A write as another process with the database open would make it (the MAC is left alone). */
const foreign = (sql: string, ...params: unknown[]) =>
  db()
    .conn.prepare(sql)
    .run(...params);

describe('covered consumers verify at each read (adv-m3 tools #2)', () => {
  it('settings: a guardrails.* value changed after unlock is not honoured', async () => {
    const client = await open();
    await client.settings.set({ key: 'guardrails.denylistExtra', value: ['~/secret'] });
    expect(t?.core.settings.get('guardrails.denylistExtra')).toEqual(['~/secret']);
    foreign("update settings set value = '[]' where key = 'guardrails.denylistExtra'");
    expect(t?.core.settings.get('guardrails.denylistExtra')).toEqual(['~/secret']);
    expect((await client.settings.all({})).workspace['guardrails.denylistExtra']).toEqual([
      '~/secret',
    ]);
  });

  it('L03 AC 32 / N18: the desktop sees the same narrowing after deletion as the policy', async () => {
    const client = await open();
    const key = 'guardrails.denylistExtra';
    await client.settings.set({ key, value: ['~/keep'] });
    foreign('delete from settings where key = ?', key);
    expect((await client.settings.all({})).workspace[key]).toEqual(['~/keep']);
    expect(t?.core.settings.get(key)).toEqual(['~/keep']);
  });

  it('L03 AC 32: before setup a foreign setting cannot expand the sandbox', async () => {
    const client = await open({ setup: false });
    const key = 'guardrails.sandboxReadExtra';
    if (!home) throw new Error('missing test home');
    foreign(
      "insert into settings (key,value,updated_at,updated_by) values(?,?,0,'system')",
      key,
      JSON.stringify([home.path]),
    );
    expect(t?.core.settings.get(key)).toEqual([]);
    expect((await client.settings.all({})).workspace[key]).toEqual([]);
    await expect(client.settings.set({ key, value: [home.path] })).rejects.toMatchObject({
      code: 'vault.locked',
    });
    await client.settings.set({ key: 'guardrails.denylistExtra', value: ['~/keep'] });
    expect(t?.core.settings.get('guardrails.denylistExtra')).toEqual(['~/keep']);
    expect((await client.settings.all({})).workspace['guardrails.denylistExtra']).toEqual([
      '~/keep',
    ]);
  });

  it('R102: a foreign consent before setup and a replay on restart are withheld', async () => {
    const client = await open({ setup: false });
    foreign('update model_defaults set fallback_allow_crossing = 1 where id = 1');
    expect((await client.providers.defaults({})).fallback.allowCrossing).toBe(false);
    const fallback = { enabled: true, modelId: null };
    expect((await client.providers.setFallback(fallback)).value.fallback.allowCrossing).toBe(false);
    await client.providers.setFallback({ ...fallback, allowCrossing: true });
    expect((await client.providers.defaults({})).fallback.allowCrossing).toBe(true);
    t?.close();
    const reopened = await open({ setup: false });
    expect((await reopened.providers.defaults({})).fallback.allowCrossing).toBe(false);
  });

  it('R102: editing the fallback without granting consent cannot sign a foreign grant', async () => {
    const client = await open();
    foreign('update model_defaults set fallback_allow_crossing = 1 where id = 1');
    await client.providers.setFallback({ enabled: true, modelId: null });
    expect((await client.providers.defaults({})).fallback.allowCrossing).toBe(false);
  });

  it('budgets: a raised limit is not honoured', async () => {
    const client = await open();
    const before = (await client.guardrails.budgets({})).find((b) => b.scope === 'run');
    foreign(
      "update budgets set limit_micro_usd = 900000000000 where id = 'bud_00000000000000000000000001'",
    );
    const after = (await client.guardrails.budgets({})).find((b) => b.scope === 'run');
    expect(after?.limitMicroUsd).toBe(before?.limitMicroUsd);
  });

  it('tool_definitions: a re-enabled tool stays disabled', async () => {
    const client = await open();
    await client.tools.setOverride({ name: 'read_file', enabled: false });
    foreign("update tool_definitions set enabled = 1 where name = 'read_file'");
    const listed = await client.tools.list({});
    expect(listed.items.find((i) => i.name === 'read_file')?.enabled).toBe(false);
  });

  it('unsandboxed_targets: an allow_unsandboxed row inserted after unlock is not honoured', async () => {
    const client = await open();
    foreign(
      `insert into unsandboxed_targets (target_key, allow_unsandboxed, ack_at, ack_source, mac)
       values ('local', 1, 1, 'guardrails', 'vk_x:9:AAAA')
       on conflict (target_key) do update set allow_unsandboxed = 1, ack_at = 1`,
    );
    const local = (await client.guardrails.state({})).sandbox.find((r) => r.target === 'local');
    expect(local?.allowUnsandboxed).toBe(false);
  });

  it('model_defaults: a crossing consent written after unlock is not honoured', async () => {
    const client = await open();
    foreign('update model_defaults set fallback_allow_crossing = 1 where id = 1');
    expect((await client.providers.defaults({})).fallback.allowCrossing).toBe(false);
  });

  it('adv-m3 tools #11: a guardrails.* narrowing made while locked is decided on while locked', async () => {
    let client = await open();
    await client.settings.set({ key: 'guardrails.denylistExtra', value: ['~/a'] });
    t?.close();
    client = await open({ unlock: false });
    await client.settings.set({ key: 'guardrails.denylistExtra', value: ['~/a', '~/b'] });
    // The stored row is untouched (an overlay row holds the narrowing)...
    expect(
      db()
        .conn.prepare("select value from settings where key = 'guardrails.denylistExtra'")
        .pluck()
        .get(),
    ).toBe('["~/a"]');
    // ...and every reader of the kernel's settings already applies it.
    expect(t?.core.settings.get('guardrails.denylistExtra')).toEqual(['~/a', '~/b']);
    expect((await client.settings.all({})).workspace['guardrails.denylistExtra']).toEqual([
      '~/a',
      '~/b',
    ]);
  });
});
