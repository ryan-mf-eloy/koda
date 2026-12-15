import type { Buffer } from 'node:buffer';
import { open, seal, secretAad } from './crypto';
import type { KeyRow } from './vault-keys';
import type { VaultContext } from './vault-state';

/**
 * Re-encryption under the active key (L03 §5.2) and its resumption (§6 "Re-key interrupted").
 * Each batch of 200 rows is its own transaction and every row records its `key_id`, so a re-key
 * that dies mid-way leaves a readable mix: the next unlock also unwraps every retired key that a
 * secret still references, finishes the re-encryption and only then retires those keys.
 */

export const REKEY_BATCH = 200;

interface SecretCipherRow {
  id: string;
  kind: string;
  key_id: string;
  nonce: Buffer;
  ciphertext: Buffer;
  status: string;
}

/** What the unlock that just succeeded can open a retired key's wrap with. */
export interface RetiredUnwrap {
  passphrase?: string;
  recoveryPassphrase?: string;
}

export function createReencrypt(ctx: VaultContext) {
  const { deps, rows } = ctx;

  /**
   * Re-seals every secret under a key this process holds (other than `newId`) with `newKey`;
   * rows under a key it does not hold are left as they are. Returns how many values moved.
   */
  function reencryptAll(newId: string, newKey: Buffer): number {
    const select = deps.db.conn.prepare(
      'select id, kind, key_id, nonce, ciphertext, status from secrets where key_id = ? limit ?',
    );
    let rewrapped = 0;
    for (const [oldId, oldKey] of [...ctx.keys]) {
      if (oldId === newId) continue;
      for (;;) {
        const batch = select.all(oldId, REKEY_BATCH) as SecretCipherRow[];
        if (batch.length === 0) break;
        deps.db.write((tx) => {
          const resealed = tx.conn.prepare(
            'update secrets set nonce = ?, ciphertext = ?, key_id = ? where id = ?',
          );
          // Orphaned or damaged rows carry no value to re-seal: only their key id moves.
          const moved = tx.conn.prepare(
            `update secrets set key_id = ?,
               status = case when status = 'ok' then 'unreadable' else status end where id = ?`,
          );
          for (const row of batch) {
            const plain =
              row.status === 'ok' ? open(oldKey, row, secretAad(row.id, oldId, row.kind)) : null;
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
        deps.fault?.('rekey.afterBatch');
      }
    }
    return rewrapped;
  }

  /** Sets `retired_at` on retired keys nothing references and zeroes every non-active key. */
  function retire(activeId: string): void {
    deps.db.write((tx) => rows.retireUnused(tx, deps.clock.now()));
    for (const [id, key] of [...ctx.keys]) {
      if (id !== activeId) {
        key.fill(0);
        ctx.keys.delete(id);
      }
    }
  }

  async function unwrapOne(row: KeyRow, how: RetiredUnwrap): Promise<Buffer | null> {
    if (how.recoveryPassphrase !== undefined && row.recoveryWrappedKey) {
      const key = await ctx.unwrapPassphrase(row, 'recovery', how.recoveryPassphrase);
      if (key) return key;
    }
    if (row.wrapMethod === 'passphrase-scrypt') {
      return how.passphrase === undefined
        ? null
        : ctx.unwrapPassphrase(row, 'passphrase', how.passphrase);
    }
    return ctx.unwrapKeychain(row);
  }

  /** Holds every retired key a secret still references, where `how` opens it (§6). */
  async function holdRetired(how: RetiredUnwrap): Promise<void> {
    for (const row of rows.referencedRetired()) {
      if (ctx.keys.has(row.id)) continue;
      try {
        const key = await unwrapOne(row, how);
        if (key) ctx.keys.set(row.id, key);
        else deps.logger.warn('vault: a retired key could not be unwrapped', { keyId: row.id });
      } catch (error) {
        deps.logger.warn('vault: a retired key could not be unwrapped', { keyId: row.id, error });
      }
    }
  }

  /**
   * Finishes an interrupted re-key (unlocked vault): re-encrypts what is still under a held
   * retired key, then retires it. A failure is logged; the mix stays readable and the next unlock
   * tries again.
   */
  function resume(): void {
    const active = rows.active();
    const key = active ? ctx.keys.get(active.id) : undefined;
    if (!active || !key || ctx.keys.size < 2) return;
    try {
      const rewrapped = reencryptAll(active.id, key);
      retire(active.id);
      deps.logger.info('vault: interrupted rekey finished', { rewrapped });
    } catch (error) {
      deps.logger.warn('vault: rekey resume failed; retried at the next unlock', { error });
    }
  }

  return { reencryptAll, retire, holdRetired, resume };
}

export type Reencrypt = ReturnType<typeof createReencrypt>;
