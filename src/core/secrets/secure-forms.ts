import {
  SECURE_FORM_TTL_MS,
  type SecretRef,
  type SecureFormField,
} from '@koda/contracts/entities/vault';
import type { Principal } from '@koda/contracts/principal';
import type { KodaInputs, KodaOutputs } from '@koda/contracts/rpc';
import { KodaError } from '../kernel';
import { hintFor } from './crypto';
import { vaultTopic } from './emit';
import { createFormClaims } from './form-claims';
import { expireInTx, fieldsOf, formPayload, isDue, type FormRow } from './form-rows';
import { checkValueSize } from './secret-cipher';
import { REVEALABLE_KINDS, refOf } from './secret-rows';
import type { StoreDeps } from './secret-store';

/**
 * The Secure Form (L03 §4.2, §5.4), `ui` origin (agent forms need runs: M3). A form is created by
 * an owner screen, answered once (`UPDATE … WHERE state = 'pending'`: first answer wins), and its
 * refs stay unowned until the owner command claims them. Unclaimed refs are deleted at expiry.
 */

export function createSecureForms(deps: StoreDeps) {
  const { db, feed, clock, emit, cipher, redactor } = deps;
  const byId = db.conn.prepare('select * from secure_forms where id = ?');
  const get = (id: string) => byId.get(id) as FormRow | undefined;
  /** Loads a form, expiring it first when its time has passed. */
  function load(id: string): FormRow {
    const row = get(id);
    if (!row) throw new KodaError('secure_form.not_found');
    if (!isDue(row, clock.now())) return row;
    db.write((tx) => {
      const entries = expireInTx(tx, row, redactor);
      if (entries.length > 0) feed.append(tx, entries);
    });
    throw new KodaError('secure_form.expired');
  }

  function create(
    input: KodaInputs['secrets']['createForm'],
    principal: Principal,
  ): KodaOutputs['secrets']['createForm'] {
    const id = deps.ids.next('sfm');
    const now = clock.now();
    db.write((tx) => {
      tx.conn
        .prepare(
          `insert into secure_forms (id, origin, purpose_key, fields, expires_at, created_at)
           values (?, 'ui', ?, ?, ?, ?)`,
        )
        .run(id, input.purposeKey, JSON.stringify(input.fields), now + SECURE_FORM_TTL_MS, now);
      emit.emit(tx, 'secure_form.requested', principal, {
        formId: id,
        origin: 'ui',
        purposeKey: input.purposeKey,
      });
    });
    return { value: { requestId: id }, changeSeq: feed.head() };
  }

  /** The typed values by field name; `value` is the one-field shorthand. */
  function valuesFor(
    fields: SecureFormField[],
    input: KodaInputs['secrets']['submitRequested'],
  ): Map<SecureFormField, string> {
    let values: Record<string, string>;
    if ('value' in input) {
      const only = fields.length === 1 ? fields[0] : undefined;
      if (!only) throw new KodaError('rpc.invalid_input', { detail: 'invalid: value' });
      values = { [only.name]: input.value };
    } else {
      values = input.values;
    }
    const byName = new Map(fields.map((f) => [f.name, f]));
    const out = new Map<SecureFormField, string>();
    for (const [name, value] of Object.entries(values)) {
      const field = byName.get(name);
      if (!field) throw new KodaError('rpc.invalid_input', { detail: `invalid: values.${name}` });
      checkValueSize(value);
      if (value.length > 0) out.set(field, value);
    }
    for (const field of fields) {
      if (field.required && !out.has(field)) {
        throw new KodaError('rpc.invalid_input', { detail: `invalid: values.${field.name}` });
      }
    }
    return out;
  }

  function submit(
    input: KodaInputs['secrets']['submitRequested'],
    principal: Principal,
  ): KodaOutputs['secrets']['submitRequested'] {
    if (principal !== 'local-desktop') {
      throw new KodaError('rpc.forbidden', { params: { reason: 'principal' } });
    }
    const form = load(input.requestId);
    if (form.state === 'expired') throw new KodaError('secure_form.expired');
    if (form.state !== 'pending') throw new KodaError('secure_form.answered');
    const values = valuesFor(fieldsOf(form), input);
    deps.vault.requireUnlocked();
    const now = clock.now();
    const refs: Record<string, SecretRef> = {};
    const created: { id: string; field: SecureFormField; value: string }[] = [];
    const changeSeq = db.write((tx) => {
      const won = tx.conn
        .prepare(
          "update secure_forms set state = 'submitted', answered_at = ? where id = ? and state = 'pending'",
        )
        .run(now, form.id).changes;
      if (won === 0) throw new KodaError('secure_form.answered');
      const insert = tx.conn.prepare(
        `insert into secrets (id, kind, label, hint, key_id, nonce, ciphertext, revealable,
           created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const [field, value] of values) {
        const id = deps.ids.next('sec');
        const sealed = cipher.seal(id, field.secretKind, value);
        const revealable = REVEALABLE_KINDS.has(field.secretKind) ? 1 : 0;
        const hint = hintFor(field.secretKind, value);
        insert.run(
          id,
          field.secretKind,
          field.label,
          hint,
          sealed.keyId,
          sealed.nonce,
          sealed.ciphertext,
          revealable,
          now,
          now,
        );
        refs[field.name] = refOf(id);
        created.push({ id, field, value });
        emit.emit(
          tx,
          'secret.created',
          principal,
          {
            secretId: id,
            kind: field.secretKind,
            label: field.label,
            ownerKind: null,
            ownerId: null,
          },
          { kind: 'secret', id },
        );
      }
      tx.conn
        .prepare('update secure_forms set result_refs = ? where id = ?')
        .run(JSON.stringify(refs), form.id);
      emit.emit(tx, 'secure_form.submitted', principal, formPayload(form));
      return feed.append(tx, [vaultTopic(), ...created.map((c) => vaultTopic(c.id))]);
    });
    for (const c of created) redactor.addSecret(c.id, c.field.label, c.field.secretKind, c.value);
    return { value: { ok: true, refs }, changeSeq };
  }

  function cancel(
    input: KodaInputs['secrets']['cancelRequested'],
    principal: Principal,
  ): KodaOutputs['secrets']['cancelRequested'] {
    let form: FormRow;
    try {
      form = load(input.requestId);
    } catch (error) {
      if (error instanceof KodaError && error.code === 'secure_form.expired') {
        throw new KodaError('secure_form.answered');
      }
      throw error;
    }
    const changeSeq = db.write((tx) => {
      const won = tx.conn
        .prepare(
          "update secure_forms set state = 'cancelled', answered_at = ? where id = ? and state = 'pending'",
        )
        .run(clock.now(), form.id).changes;
      if (won === 0) throw new KodaError('secure_form.answered');
      emit.emit(tx, 'secure_form.cancelled', principal, formPayload(form));
      return feed.head();
    });
    return { value: { ok: true }, changeSeq };
  }

  /** Expires every due form (the 30 min rule, §4.2). Returns how many changed. */
  function sweep(): number {
    const due = db.conn
      .prepare(
        `select * from secure_forms where expires_at <= ?
           and (state = 'pending' or (state = 'submitted' and claimed_by is null))`,
      )
      .all(clock.now()) as FormRow[];
    if (due.length === 0) return 0;
    db.write((tx) => {
      const entries = due.flatMap((row) => expireInTx(tx, row, redactor));
      if (entries.length > 0) feed.append(tx, entries);
    });
    return due.length;
  }

  const claims = createFormClaims({ db, feed, clock, emit });
  return {
    create,
    submit,
    cancel,
    claim: claims.claim,
    bindUnbound: claims.bindUnbound,
    peek: claims.peek,
    sweep,
  };
}

export type SecureForms = ReturnType<typeof createSecureForms>;
