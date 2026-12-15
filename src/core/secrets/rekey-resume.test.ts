import { afterEach, describe, expect, it } from 'vitest';
import { testKeyWrapper } from '../api/testing';
import { migratedTestDb, type MigratedTestDb } from '../db/testing';
import { KodaError } from '../kernel';
import type { Secrets } from './create-secrets';
import type { SecretRow } from './secret-rows';
import { secretsHarness, type HarnessOptions } from './test-harness';
import type { VaultKeyWrapper } from './ports';

/** L03 §5.2, §6 "Re-key interrupted", AC 5 (adversarial review M1 #1). */

const P = 'local-desktop' as const;
const PASS = 'correct horse battery staple';
const COUNT = 250; // more than one batch of 200

let t: MigratedTestDb;
let open: Secrets[] = [];
afterEach(() => {
  for (const s of open) s.close();
  open = [];
  t.close();
});

function start(options: HarnessOptions = {}): Secrets {
  const s = secretsHarness(t, options);
  open.push(s);
  return s;
}

/** Throws at the first `rekey.afterBatch`: the Core died after one committed batch. */
function crashAfterFirstBatch(): (point: string) => void {
  let armed = true;
  return (point) => {
    if (point === 'rekey.afterBatch' && armed) {
      armed = false;
      throw new KodaError('core.internal', { detail: 'injected crash', retryable: false });
    }
  };
}

async function fill(s: Secrets): Promise<Map<string, string>> {
  const values = new Map<string, string>();
  for (let i = 0; i < COUNT; i++) {
    const value = `value-${String(i).padStart(4, '0')}-abcdefgh`;
    const out = await s.api.setSecret({ kind: 'api-key', label: `k${i}`, value }, P);
    values.set(out.value.ref, value);
  }
  return values;
}

const keyIds = () =>
  t.db.conn.prepare('select distinct key_id from secrets').pluck().all() as string[];
const statuses = () =>
  t.db.conn.prepare('select distinct status from secrets').pluck().all() as string[];
const keyRows = () =>
  t.db.conn.prepare('select id, status, retired_at from vault_keys order by created_at').all() as {
    id: string;
    status: string;
    retired_at: number | null;
  }[];

function readAll(s: Secrets, values: Map<string, string>): void {
  for (const [ref, value] of values) {
    expect(s.store.resolve(ref as `secret://${string}`)).toBe(value);
  }
}

describe('interrupted rekey (L03 §5.2, §6)', () => {
  it('L03 AC 5: passphrase mode — a rekey killed after the first batch stays readable and the next unlock finishes it', async () => {
    t = migratedTestDb();
    let s = start({ fault: crashAfterFirstBatch() });
    await s.api.vaultSetup({ method: 'passphrase', passphrase: PASS }, P);
    const values = await fill(s);
    await expect(s.api.vaultRekey({ passphrase: PASS }, P)).rejects.toMatchObject({
      code: 'core.internal',
    });
    expect(keyIds()).toHaveLength(2); // a readable mix
    readAll(s, values);

    s.close();
    s = start();
    await s.vault.ready();
    await s.api.vaultUnlock({ passphrase: PASS }, P);
    expect(statuses()).toEqual(['ok']);
    const [oldKey, newKey] = keyRows();
    expect(keyIds()).toEqual([newKey?.id]);
    expect(oldKey).toMatchObject({ status: 'retired' });
    expect(oldKey?.retired_at).not.toBeNull();
    readAll(s, values);
  });

  it('L03 AC 5: safe-storage mode — the boot unlock resumes the rekey; nothing is marked unreadable', async () => {
    t = migratedTestDb();
    const wrapper: VaultKeyWrapper = testKeyWrapper();
    let s = start({ keyWrapper: wrapper, fault: crashAfterFirstBatch() });
    await s.vault.ready();
    const values = await fill(s);
    await expect(s.api.vaultRekey({}, P)).rejects.toMatchObject({ code: 'core.internal' });

    s.close();
    s = start({ keyWrapper: wrapper });
    await s.vault.ready();
    expect((await s.api.vaultStatus()).state).toBe('unlocked');
    expect(statuses()).toEqual(['ok']);
    expect(keyIds()).toHaveLength(1);
    readAll(s, values);
  });

  it('a row whose key this process does not hold fails vault.unreadable and is not marked', async () => {
    t = migratedTestDb();
    const s = start();
    await s.api.vaultSetup({ method: 'passphrase', passphrase: PASS }, P);
    const out = await s.api.setSecret({ kind: 'api-key', label: 'k', value: 'value-0123456' }, P);
    const id = out.value.ref.slice('secret://'.length);
    // A retired key whose wrap this process cannot open, still referenced by the row.
    t.db.write((tx) => {
      tx.conn
        .prepare(
          `insert into vault_keys (id, status, wrap_method, wrapped_key, check_value, created_at)
           values ('vk_unheld', 'retired', 'safe-storage', x'00', x'00', 0)`,
        )
        .run();
      tx.conn.prepare("update secrets set key_id = 'vk_unheld' where id = ?").run(id);
    });
    expect(() => s.store.resolve(out.value.ref)).toThrow(
      expect.objectContaining({ code: 'vault.unreadable' }),
    );
    const row = t.db.conn.prepare('select * from secrets where id = ?').get(id) as SecretRow;
    expect(row.status).toBe('ok');
  });
});
