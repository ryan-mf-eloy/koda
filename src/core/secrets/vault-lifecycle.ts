import type { Buffer } from 'node:buffer';
import type { Principal } from '@koda/contracts/principal';
import type { KodaInputs } from '@koda/contracts/rpc';
import { KodaError } from '../kernel';
import { open, seal, secretAad } from './crypto';
import { distinctEntries, ownerTopic, vaultTopic } from './emit';
import { checkStrength, invalidState } from './vault-commands';
import type { VaultContext } from './vault-state';

/**
 * Vault commands that replace the data key (L03 §5.2): `vault.rekey` (new key, secrets
 * re-encrypted in batches of 200, old key retired once unreferenced) and `vault.reset` (new key,
 * every secret `orphaned`).
 */

type RekeyInput = KodaInputs['vault']['rekey'];

export const REKEY_BATCH = 200;

interface SecretCipherRow {
  id: string;
  kind: string;
  key_id: string;
  nonce: Buffer;
  ciphertext: Buffer;
  status: string;
}

export function createVaultLifecycle(ctx: VaultContext) {
  const { deps, rows } = ctx;

  /** Re-encrypts every secret not under `newId`; returns how many values were re-sealed. */
  function reencryptAll(newId: string, newKey: Buffer): number {
    const select = deps.db.conn.prepare(
      'select id, kind, key_id, nonce, ciphertext, status from secrets where key_id <> ? limit ?',
    );
    let rewrapped = 0;
    for (;;) {
      const batch = select.all(newId, REKEY_BATCH) as SecretCipherRow[];
      if (batch.length === 0) return rewrapped;
      deps.db.write((tx) => {
        const resealed = tx.conn.prepare(
          'update secrets set nonce = ?, ciphertext = ?, key_id = ? where id = ?',
        );
        const moved = tx.conn.prepare(
          `update secrets set key_id = ?,
             status = case when status = 'ok' then 'unreadable' else status end where id = ?`,
        );
        for (const row of batch) {
          const oldKey = ctx.keys.get(row.key_id);
          const plain =
            row.status === 'ok' && oldKey
              ? open(oldKey, row, secretAad(row.id, row.key_id, row.kind))
              : null;
          if (plain) {
            const sealed = seal(newKey, plain, secretAad(row.id, newId, row.kind), deps.random);
            plain.fill(0);
            resealed.run(sealed.nonce, sealed.ciphertext, newId, row.id);
            rewrapped += 1;
          } else {
            moved.run(newId, row.id);
          }
        }
      });
    }
  }

  async function rekey(input: RekeyInput, principal: Principal): Promise<number> {
    const row = rows.active();
    const oldKey = row ? ctx.keys.get(row.id) : undefined;
    if (ctx.state !== 'unlocked' || !row || !oldKey) throw new KodaError('vault.locked');
    const passphraseMode = row.wrapMethod === 'passphrase-scrypt';
    const drop = 'dropRecovery' in input && input.dropRecovery === true;
    const recoveryPass = 'recoveryPassphrase' in input ? input.recoveryPassphrase : undefined;
    if (passphraseMode && input.passphrase === undefined) {
      throw new KodaError('rpc.invalid_input', { detail: 'invalid: passphrase' });
    }
    if (row.recoveryWrappedKey && !drop && recoveryPass === undefined) {
      throw new KodaError('rpc.invalid_input', { detail: 'invalid: recoveryPassphrase' });
    }
    if (passphraseMode && input.passphrase !== undefined) {
      const check = await ctx.unwrapPassphrase(row, 'passphrase', input.passphrase);
      const same = check?.equals(oldKey) ?? false;
      check?.fill(0);
      if (!same) throw new KodaError('vault.wrong_passphrase');
    }
    if (recoveryPass !== undefined) {
      if (row.recoveryWrappedKey) {
        const check = await ctx.unwrapPassphrase(row, 'recovery', recoveryPass);
        const same = check?.equals(oldKey) ?? false;
        check?.fill(0);
        if (!same) throw new KodaError('vault.wrong_passphrase');
      } else {
        checkStrength(recoveryPass);
      }
    }

    const choice =
      passphraseMode && input.passphrase !== undefined
        ? { passphrase: input.passphrase }
        : 'safe-storage';
    const made = await ctx.prepareNewKey(choice, drop ? undefined : recoveryPass);
    deps.db.write((tx) => {
      rows.deactivate(tx, row.id);
      ctx.newKey(tx, made);
    });
    ctx.keys.set(made.id, made.key);
    const rewrapped = reencryptAll(made.id, made.key);
    deps.db.write((tx) => {
      rows.retireUnused(tx, deps.clock.now());
      deps.emit.emit(tx, 'vault.rekeyed', principal, { keyId: made.id, rewrapped });
      deps.feed.append(tx, [vaultTopic()]);
    });
    for (const [id, key] of ctx.keys) {
      if (id !== made.id) {
        key.fill(0);
        ctx.keys.delete(id);
      }
    }
    return rewrapped;
  }

  /**
   * `vault.reset` (L03 §4.1, §5.2) from `locked` or `unreadable`, after a native confirm. The new
   * key is wrapped by `safeStorage`; where no secure OS key store exists it fails
   * `vault.unavailable` and changes nothing (M1: the input carries no new passphrase).
   */
  async function reset(principal: Principal): Promise<number> {
    if (ctx.state !== 'locked' && ctx.state !== 'unreadable') throw invalidState(ctx);
    const confirmed = await deps.confirm('vault.reset.confirm_title', 'vault.reset.confirm_detail');
    if (!confirmed) throw new KodaError('rpc.cancelled');
    const secure = await ctx.secureBackend().catch(() => false);
    if (!secure)
      throw new KodaError('vault.unavailable', { detail: 'reset needs an OS key store' });
    const made = await ctx.prepareNewKey('safe-storage');
    return deps.db.write((tx) => {
      const old = rows.active();
      if (old) rows.deactivate(tx, old.id);
      ctx.newKey(tx, made);
      const owners = tx.conn.prepare('select distinct owner_kind, owner_id from secrets').all() as {
        owner_kind: string | null;
        owner_id: string | null;
      }[];
      const orphaned = tx.conn
        .prepare(
          `update secrets set status = 'orphaned', ciphertext = x'', key_id = ?, allow_on_hosts = 0,
             rev = rev + 1, updated_at = ?`,
        )
        .run(made.id, deps.clock.now()).changes;
      rows.deleteAllBut(tx, made.id);
      deps.emit.emit(tx, 'vault.reset', principal, { keyId: made.id, orphaned });
      deps.feed.append(
        tx,
        distinctEntries(owners.map((o) => ownerTopic(o.owner_kind, o.owner_id))),
      );
      ctx.activate(tx, made.id, made.key);
      return orphaned;
    });
  }

  return { rekey, reset };
}
