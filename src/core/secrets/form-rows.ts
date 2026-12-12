import {
  SecureFormFieldsSchema,
  type SecretRef,
  type SecureFormField,
} from '@koda/contracts/entities/vault';
import type { Id } from '@koda/contracts/ids';
import type { ChangeEntry, WriteTx } from '../db';
import { KodaError } from '../kernel';
import type { SecretRedactor } from './ports';

/** `secure_forms` rows (L03 §2) and the expiry rule of §4.2. */

export interface FormRow {
  id: Id<'sfm'>;
  origin: 'agent' | 'ui';
  /** Agent forms (L03 §5.4): the requesting agent and the origins the value may reach. */
  agent_id?: string | null;
  target_origins?: string | null;
  purpose_key: string;
  fields: string;
  state: 'pending' | 'submitted' | 'cancelled' | 'expired';
  result_refs: string | null;
  claimed_by: string | null;
  expires_at: number;
}

/** Stored JSON is data from disk: parsed with the contract schema. */
export function fieldsOf(row: FormRow): SecureFormField[] {
  const parsed = SecureFormFieldsSchema.safeParse(JSON.parse(row.fields));
  if (!parsed.success) throw new KodaError('core.internal', { detail: 'bad secure_forms.fields' });
  return parsed.data;
}

export function refsOf(row: FormRow): Record<string, SecretRef> {
  return row.result_refs ? (JSON.parse(row.result_refs) as Record<string, SecretRef>) : {};
}

export const idOfRef = (ref: string): Id<'sec'> => ref.slice('secret://'.length) as Id<'sec'>;

/** A pending form, or a submitted one nobody claimed, whose 30 minutes have passed. */
export function isDue(row: FormRow, now: number): boolean {
  return (
    now >= row.expires_at &&
    (row.state === 'pending' || (row.state === 'submitted' && row.claimed_by === null))
  );
}

export function formPayload(row: FormRow) {
  return { formId: row.id, origin: row.origin, purposeKey: row.purpose_key };
}

/** pending → expired; submitted and unclaimed → expired with its refs deleted (§4.2). */
export function expireInTx(tx: WriteTx, row: FormRow, redactor: SecretRedactor): ChangeEntry[] {
  const entries: ChangeEntry[] = [];
  if (row.state === 'submitted' && row.claimed_by === null) {
    const del = tx.conn.prepare('delete from secrets where id = ? and owner_kind is null');
    for (const ref of Object.values(refsOf(row))) {
      const id = idOfRef(ref);
      if (del.run(id).changes > 0) {
        entries.push({ topic: 'vault', entityId: id, op: 'delete' });
        tx.afterCommit(() => redactor.removeSecret(id));
      }
    }
  }
  tx.conn.prepare("update secure_forms set state = 'expired' where id = ?").run(row.id);
  return entries;
}
