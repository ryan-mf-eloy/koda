import type { SecretOwnerKind, SecretRef } from '@koda/contracts/entities/vault';
import type { ChangeEntry, Db, ChangeFeed, WriteTx } from '../db';
import { KodaError, type Clock } from '../kernel';
import { distinctEntries, ownerTopic, vaultTopic, type Emitter } from './emit';
import { idOfRef, isDue, refsOf, type FormRow } from './form-rows';
import type { SecretRow } from './secret-rows';
import { secretPayload } from './secret-store';

/**
 * `claimForm` / `peekForm` (L03 §3.1, §5.4): an owner command (L04 `providers.addCredential`, L16
 * `startConnect`, …) binds the refs of a submitted `ui` form to itself in its own transaction, so
 * nothing here opens a write of its own.
 */
export function createFormClaims(deps: { db: Db; feed: ChangeFeed; clock: Clock; emit: Emitter }) {
  const byId = deps.db.conn.prepare('select * from secure_forms where id = ?');

  function submitted(formId: string): { form: FormRow; refs: Record<string, SecretRef> } {
    const form = byId.get(formId) as FormRow | undefined;
    if (!form || form.origin !== 'ui' || form.state === 'pending') {
      throw new KodaError('secure_form.not_found');
    }
    if (isDue(form, deps.clock.now()) || form.state === 'expired') {
      throw new KodaError('secure_form.expired');
    }
    if (form.state !== 'submitted' || form.claimed_by !== null) {
      throw new KodaError('secure_form.answered');
    }
    return { form, refs: refsOf(form) };
  }

  function claim(
    tx: WriteTx,
    formId: string,
    owner: { ownerKind: SecretOwnerKind; ownerId: string },
  ): Record<string, SecretRef> {
    const { form, refs } = submitted(formId);
    const update = tx.conn.prepare(
      `update secrets set owner_kind = ?, owner_id = ?, rev = rev + 1, updated_at = ?
        where id = ? and owner_kind is null`,
    );
    const select = tx.conn.prepare('select * from secrets where id = ?');
    const entries: (ChangeEntry | null)[] = [ownerTopic(owner.ownerKind, owner.ownerId)];
    for (const ref of Object.values(refs)) {
      const id = idOfRef(ref);
      update.run(owner.ownerKind, owner.ownerId, deps.clock.now(), id);
      const row = select.get(id) as SecretRow | undefined;
      if (row) {
        deps.emit.emit(tx, 'secret.updated', 'system', secretPayload(row), { kind: 'secret', id });
        entries.push(vaultTopic(id));
      }
    }
    tx.conn
      .prepare('update secure_forms set claimed_by = ? where id = ?')
      .run(`${owner.ownerKind}:${owner.ownerId}`, form.id);
    deps.feed.append(tx, distinctEntries(entries));
    return refs;
  }

  return { claim, peek: (formId: string) => submitted(formId).refs };
}
