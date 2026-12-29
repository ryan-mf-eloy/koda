import { AUTOMATION_LIMITS } from '@koda/contracts/entities/automations';
import type { Principal } from '@koda/contracts/principal';
import type { WriteTx } from '../../db';
import { KodaError } from '../../kernel';
import { baseOf, type AutomationsCtx } from './context';
import {
  assertPrecheck,
  columnsOf,
  precheckColumns,
  type Definition,
  type DraftInput,
  type PatchInput,
} from './draft';
import type { Dispatcher } from './dispatch';
import { enable, fromNow } from './enable';
import {
  insertRow,
  OPEN_SQL,
  patchAutomation,
  requireAutomation,
  type AutomationRow,
  type RunRow,
} from './rows';

/** Creating, editing, turning on and off, copying and deleting (L18 §3.2, §4.1). */

type Owner = AutomationRow['owner_kind'];

export function announce(
  ctx: AutomationsCtx,
  tx: WriteTx,
  automation: AutomationRow,
  name: 'automation.created' | 'automation.updated',
  principal: Principal,
): void {
  ctx.emit(tx, name, principal, { ...baseOf(automation), author: automation.author_kind });
  ctx.touch(tx, automation.id);
  tx.afterCommit(ctx.reschedule);
}

const PREFIX = { workspace: 'aut', agent: 'rtn' } as const;

export function createDefinitions(ctx: AutomationsCtx, dispatcher: Pick<Dispatcher, 'cancel'>) {
  const { db, clock } = ctx;

  function assertRoom(tx: WriteTx, owner: Owner, agentId: string | null | undefined): void {
    const [where, limit, value] =
      owner === 'workspace'
        ? (["owner_kind = 'workspace' and ? is null", AUTOMATION_LIMITS.automations, null] as const)
        : ([
            "owner_kind = 'agent' and agent_id = ?",
            AUTOMATION_LIMITS.routinesPerAgent,
            agentId,
          ] as const);
    const count = tx.conn
      .prepare(`select count(*) from automations where ${where}`)
      .pluck()
      .get(value ?? null) as number;
    if (count >= limit) throw new KodaError('automation.limit_reached', { params: { limit } });
  }

  /** The address and the secret of a webhook. The vault writes on its own, before the row. */
  async function hook(id: string, principal: Principal): Promise<Definition> {
    return {
      webhook_token: ctx.token(),
      webhook_secret_ref: await ctx.secrets.create(id, principal),
    };
  }

  /** Removes a secret that no row came to hold. */
  async function holding<T>(id: string, principal: Principal, write: () => T): Promise<T> {
    try {
      return write();
    } catch (error) {
      db.write((tx) => ctx.secrets.remove(tx, id, principal));
      throw error;
    }
  }

  return {
    async create(owner: Owner, draft: DraftInput, principal: Principal): Promise<string> {
      const id = ctx.ids.next(PREFIX[owner]);
      const columns = columnsOf(ctx, owner, draft);
      db.write((tx) => assertRoom(tx, owner, draft.agentId));
      const webhook = draft.trigger.kind === 'webhook' ? await hook(id, principal) : {};
      return holding(id, principal, () =>
        db.write((tx) => {
          assertRoom(tx, owner, draft.agentId);
          const now = clock.now();
          const on = draft.enabled !== false;
          const schedule = { trigger_kind: draft.trigger.kind, cron: null, tz: null, ...columns };
          insertRow(tx.conn, 'automations', {
            id,
            owner_kind: owner,
            ...columns,
            ...webhook,
            enabled: on ? 1 : 0,
            paused_reason: on ? null : 'user',
            ...fromNow(schedule, now),
            ...(on ? {} : { next_run_at: null }),
            created_at: now,
            updated_at: now,
          });
          announce(ctx, tx, requireAutomation(tx.conn, id), 'automation.created', principal);
          return id;
        }),
      );
    },

    async update(id: string, patch: PatchInput, principal: Principal): Promise<void> {
      const stored = requireAutomation(db.conn, id);
      const needsHook = patch.trigger?.kind === 'webhook' && stored.webhook_token === null;
      columnsOf(ctx, stored.owner_kind, patch, stored);
      const webhook = needsHook ? await hook(id, principal) : {};
      const write = () =>
        db.write((tx) => {
          const before = requireAutomation(tx.conn, id);
          const columns = { ...columnsOf(ctx, before.owner_kind, patch, before), ...webhook };
          const now = clock.now();
          const after = { ...before, ...columns };
          const moved =
            after.cron !== before.cron ||
            after.tz !== before.tz ||
            after.trigger_kind !== before.trigger_kind;
          const leaves = before.trigger_kind === 'webhook' && after.trigger_kind !== 'webhook';
          if (leaves) ctx.secrets.remove(tx, id, principal);
          // A conversation belongs to the agent that answers in it.
          const moves = after.agent_id !== before.agent_id;
          if (moves) ctx.engine.releaseThreads(tx, id);
          const confirmed = patch.confirmAuthor === true && before.author_kind === 'agent';
          patchAutomation(tx.conn, id, {
            ...columns,
            ...(leaves ? { webhook_token: null, webhook_secret_ref: null } : {}),
            ...(moved ? fromNow(after, now) : {}),
            ...(moved && before.enabled === 0 ? { next_run_at: null } : {}),
            ...(patch.precheck === undefined ? {} : { last_fingerprint: null }),
            ...(moves ? { run_conversation_id: null } : {}),
            ...(patch.resetHandoff || confirmed ? { handoff_after: now } : {}),
            ...(confirmed
              ? { author_kind: 'user', author_run_id: null, origin_mode_cap: null, chain_depth: 0 }
              : {}),
            rev: before.rev + 1,
            updated_at: now,
          });
          const row = requireAutomation(tx.conn, id);
          const refused =
            confirmed && row.paused_reason === 'needs-confirmation'
              ? enable(ctx, tx, row, principal)
              : null;
          announce(ctx, tx, requireAutomation(tx.conn, id), 'automation.updated', principal);
          return refused;
        });
      const refused = needsHook ? await holding(id, principal, write) : write();
      // The edit is saved. Only turning it on was refused.
      if (refused) throw new KodaError(refused);
    },

    setEnabled(id: string, on: boolean, principal: Principal): void {
      const code = db.write((tx) => {
        const automation = requireAutomation(tx.conn, id);
        if (!on) {
          // A stronger reason stays: turning it off twice must not hide what has to be fixed.
          if (automation.enabled === 1) ctx.pause(tx, automation, 'user', principal);
          return null;
        }
        const refused = enable(ctx, tx, automation, principal);
        if (!refused)
          announce(ctx, tx, requireAutomation(tx.conn, id), 'automation.updated', principal);
        return refused;
      });
      // Thrown after the commit: the cause that was found is recorded.
      if (code) throw new KodaError(code);
    },

    async duplicate(id: string, name: string, principal: Principal): Promise<string> {
      const source = requireAutomation(db.conn, id);
      const copyId = ctx.ids.next(PREFIX[source.owner_kind]);
      const webhook =
        source.trigger_kind === 'webhook'
          ? await hook(copyId, principal)
          : { webhook_token: null, webhook_secret_ref: null };
      return holding(copyId, principal, () =>
        db.write((tx) => {
          const row = requireAutomation(tx.conn, id);
          assertRoom(tx, row.owner_kind, row.agent_id);
          const now = clock.now();
          insertRow(tx.conn, 'automations', {
            ...row,
            ...webhook,
            id: copyId,
            name,
            enabled: 0,
            // What came with an import still has to be reviewed on this computer.
            paused_reason: row.paused_reason === 'import' ? 'import' : 'user',
            paused_on: null,
            runs_on_host: 0,
            rev: 1,
            run_conversation_id: null,
            handoff_after: null,
            consecutive_failures: 0,
            last_scheduled_at: now,
            next_run_at: null,
            last_fingerprint: null,
            created_at: now,
            updated_at: now,
          });
          announce(ctx, tx, requireAutomation(tx.conn, copyId), 'automation.created', principal);
          return copyId;
        }),
      );
    },

    /** In the caller's transaction, so an agent and its routines go together. */
    remove(tx: WriteTx, id: string, principal: Principal): void {
      const automation = requireAutomation(tx.conn, id);
      const open = tx.conn
        .prepare<[string], RunRow>(
          `select * from automation_runs where automation_id = ? and status in ${OPEN_SQL}`,
        )
        .all(id);
      for (const run of open) dispatcher.cancel(tx, run, principal);
      const payloads = tx.conn
        .prepare<[string], RunRow>(
          'select * from automation_runs where automation_id = ? and payload_blob is not null',
        )
        .all(id);
      for (const run of payloads)
        if (run.payload_blob !== null) ctx.payloads.drop(tx, run.payload_blob, run.id);
      ctx.secrets.remove(tx, id, principal);
      tx.conn.prepare('delete from automations where id = ?').run(id);
      ctx.emit(tx, 'automation.deleted', principal, baseOf(automation));
      ctx.touch(tx, id, 'delete');
      tx.afterCommit(ctx.engine.sweep);
      tx.afterCommit(ctx.reschedule);
    },

    setPrecheck(
      id: string,
      precheck: { argv: string[]; cwd?: string | undefined } | null,
      principal: Principal,
    ): void {
      db.write((tx) => {
        const row = requireAutomation(tx.conn, id);
        const columns = precheckColumns(precheck);
        assertPrecheck({ ...row, ...columns });
        patchAutomation(tx.conn, id, {
          ...columns,
          last_fingerprint: null,
          rev: row.rev + 1,
          updated_at: clock.now(),
        });
        announce(ctx, tx, row, 'automation.updated', principal);
      });
    },
  };
}

export type Definitions = ReturnType<typeof createDefinitions>;
