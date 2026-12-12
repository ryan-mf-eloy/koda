import {
  SECURE_FORM_TTL_MS,
  SecretIdSchema,
  SecretRefSchema,
  type SecretRef,
  type SecureFormField,
} from '@koda/contracts/entities/vault';
import type { Id } from '@koda/contracts/ids';
import type { Principal } from '@koda/contracts/principal';
import * as z from 'zod';
import type { ChangeEntry, ChangeFeed, Db, EventStore, WriteTx } from '../../db';
import type { CancelTimer, Clock, EventBus, IdGenerator, KernelEvents } from '../../kernel';
import { KodaError } from '../../kernel';
import { emitEvent } from './form-events';

type FormEventName = 'secure_form.requested' | 'secure_form.cancelled';

/**
 * Agent-origin Secure Forms (L03 §5.4 "Agent forms"): the `secure_forms` row a `request_secret`
 * call opens, the wait for its answer, and the binding of the submitted refs to the agent.
 *
 * `secrets.submitRequested` (L03) answers the form and stores the values as unowned secrets. This
 * service then binds them, in one transaction, to `agent:<id>` with `requested_by_agent` and
 * `allowed_origins = target_origins` (§5.4 step 4) and marks the form claimed, so the 30-minute
 * sweep keeps them. Only then does the run receive the ref; until then nobody holds it.
 */

/** `secure_forms.purpose_key` of agent forms; the form block carries the agent's own words. */
export const AGENT_FORM_PURPOSE = 'secure_form.purpose.agent_request';

export interface AgentFormRequest {
  agentId: string;
  conversationId: string;
  runId: string;
  /** The exact origin the value may be sent to (`https://api.example.com`). */
  origin: string;
  /** The agent's name for the secret (the stored label). */
  name: string;
}

export type AgentFormOutcome =
  { state: 'submitted'; ref: SecretRef } | { state: 'expired' | 'cancelled' };

interface Row {
  id: string;
  agent_id: string | null;
  state: 'pending' | 'submitted' | 'cancelled' | 'expired';
  target_origins: string | null;
  result_refs: string | null;
  claimed_by: string | null;
  expires_at: number;
}

export interface AgentFormsDeps {
  db: Db;
  feed: ChangeFeed;
  clock: Clock;
  ids: IdGenerator;
  bus: EventBus<KernelEvents>;
  events: EventStore;
}

/** The one field of an agent form (L08 §5.10: one `secret` field). */
export const VALUE_FIELD = 'value';

const Refs = z.record(z.string(), SecretRefSchema);
const Origins = z.array(z.string());

export function createAgentForms(deps: AgentFormsDeps) {
  const { db, clock } = deps;
  const byId = db.conn.prepare('select * from secure_forms where id = ? and origin = ?');
  const get = (id: string) => byId.get(id, 'agent') as Row | undefined;

  const formEvent = (tx: WriteTx, name: FormEventName, principal: Principal, id: Id<'sfm'>) =>
    emitEvent(
      deps.events,
      tx,
      name,
      principal,
      { formId: id, origin: 'agent', purposeKey: AGENT_FORM_PURPOSE },
      { kind: 'secure_form', id },
    );

  function open(tx: WriteTx, request: AgentFormRequest): { id: Id<'sfm'>; field: SecureFormField } {
    const id = deps.ids.next('sfm');
    const now = clock.now();
    const field: SecureFormField = {
      name: VALUE_FIELD,
      label: request.name,
      kind: 'secret',
      required: true,
      secretKind: 'generic',
    };
    tx.conn
      .prepare(
        `insert into secure_forms (id, origin, agent_id, conversation_id, run_id, target_origins,
           purpose_key, fields, expires_at, created_at)
         values (?, 'agent', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        request.agentId,
        request.conversationId,
        request.runId,
        JSON.stringify([request.origin]),
        AGENT_FORM_PURPOSE,
        JSON.stringify([field]),
        now + SECURE_FORM_TTL_MS,
        now,
      );
    formEvent(tx, 'secure_form.requested', `agent:${request.agentId}`, id);
    deps.feed.append(tx, [{ topic: 'vault', entityId: null, op: 'invalidate' }]);
    return { id, field };
  }

  /** Binds the submitted refs to the agent and its origins; `null` when they are gone. */
  function bind(row: Row): SecretRef | null {
    const agentId = row.agent_id;
    if (agentId === null) return null;
    const refs = Refs.parse(JSON.parse(row.result_refs ?? '{}'));
    const origins = Origins.parse(JSON.parse(row.target_origins ?? '[]'));
    const ref = refs[VALUE_FIELD];
    if (ref === undefined) return null;
    const secretId = SecretIdSchema.parse(ref.slice('secret://'.length));
    return db.write((tx) => {
      // The 30-minute sweep deletes unclaimed refs (L03 §4.2): bind only what is still unowned.
      const unowned = tx.conn
        .prepare('select 1 from secrets where id = ? and owner_kind is null')
        .get(secretId);
      if (unowned === undefined) return null;
      const claimed = tx.conn
        .prepare(
          "update secure_forms set claimed_by = ? where id = ? and state = 'submitted' and claimed_by is null",
        )
        .run(`agent:${agentId}`, row.id).changes;
      if (claimed === 0) return null;
      tx.conn
        .prepare(
          `update secrets set owner_kind = 'agent', owner_id = ?, requested_by_agent = ?,
              allowed_origins = ?, rev = rev + 1, updated_at = ?
            where id = ? and owner_kind is null`,
        )
        .run(agentId, agentId, JSON.stringify(origins), clock.now(), secretId);
      const label = tx.conn
        .prepare('select kind, label from secrets where id = ?')
        .get(secretId) as { kind: string; label: string } | undefined;
      if (label) {
        emitEvent(
          deps.events,
          tx,
          'secret.updated',
          'system',
          { ...label, secretId, ownerKind: 'agent', ownerId: agentId },
          { kind: 'secret', id: secretId },
        );
      }
      const entries: ChangeEntry[] = [
        { topic: 'vault', entityId: null, op: 'invalidate' },
        { topic: 'vault', entityId: secretId, op: 'upsert' },
      ];
      deps.feed.append(tx, entries);
      return ref;
    });
  }

  /** Ends a pending form without an answer (expiry, a stopped run). */
  function close(id: Id<'sfm'>, to: 'expired' | 'cancelled'): void {
    db.write((tx) => {
      const changed = tx.conn
        .prepare(
          `update secure_forms set state = ?, answered_at = ? where id = ? and state = 'pending'`,
        )
        .run(to, clock.now(), id).changes;
      if (changed === 0) return;
      if (to === 'cancelled') {
        formEvent(tx, 'secure_form.cancelled', 'system', id);
      }
      deps.feed.append(tx, [{ topic: 'vault', entityId: null, op: 'invalidate' }]);
    });
  }

  function outcomeOf(id: string): AgentFormOutcome | undefined {
    const row = get(id);
    if (!row) return { state: 'cancelled' };
    if (row.state === 'pending') return undefined;
    if (row.state !== 'submitted') return { state: row.state };
    if (row.claimed_by !== null) return { state: 'cancelled' };
    const ref = bind(row);
    return ref === null ? { state: 'expired' } : { state: 'submitted', ref };
  }

  /** Resolves once the person submits (refs bound), the form expires, or `signal` stops the run. */
  function wait(id: Id<'sfm'>, signal: AbortSignal): Promise<AgentFormOutcome> {
    return new Promise((resolve, reject) => {
      let done = false;
      let cancelTimer: CancelTimer = () => undefined;
      let unsubscribe: () => void = () => undefined;
      const finish = (outcome: AgentFormOutcome) => {
        if (done) return;
        done = true;
        cancelTimer();
        unsubscribe();
        signal.removeEventListener('abort', onAbort);
        resolve(outcome);
      };
      let busy = false;
      const check = () => {
        // Binding commits a feed entry, which calls `check` again synchronously: skip that one.
        if (done || busy) return;
        busy = true;
        try {
          const outcome = outcomeOf(id);
          if (outcome) finish(outcome);
        } catch (error) {
          done = true;
          cancelTimer();
          unsubscribe();
          reject(error instanceof Error ? error : new KodaError('core.internal'));
        } finally {
          busy = false;
        }
      };
      const onAbort = () => {
        close(id, 'cancelled');
        check();
      };
      const row = get(id);
      if (!row) {
        reject(new KodaError('secure_form.not_found'));
        return;
      }
      unsubscribe = deps.bus.on('feed.appended', check);
      cancelTimer = clock.setTimer(Math.max(0, row.expires_at - clock.now()), () => {
        close(id, 'expired');
        check();
      });
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
      check();
    });
  }

  return { open, wait };
}

export type AgentForms = ReturnType<typeof createAgentForms>;
