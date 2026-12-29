import type { PausedReason } from '@koda/contracts/entities/automations';
import type { KodaErrorCode } from '@koda/contracts/errors';
import type { Principal } from '@koda/contracts/principal';
import type { WriteTx } from '../../db';
import type { AutomationsCtx } from './context';
import { nextRun } from './schedule';
import { patchAutomation, type AutomationRow } from './rows';

/** Turning an automation on again (L18 §4.1). */

/**
 * An agent wrote it and it follows strangers' events, so a person has to confirm it first (§5.15).
 * Read from the row itself: another pause that came later does not make the question go away.
 */
export const unconfirmed = (automation: AutomationRow) =>
  automation.author_kind === 'agent' && automation.trigger_kind !== 'schedule';

/** Every cause that keeps it off, in the order of §4.1, whatever reason is recorded. */
function standing(
  ctx: AutomationsCtx,
  automation: AutomationRow,
): { reason: PausedReason; code: KodaErrorCode } | null {
  const agent = automation.agent_id === null ? undefined : ctx.agents.get(automation.agent_id);
  if (!agent) return { reason: 'agent-missing', code: 'automation.agent_missing' };
  if (agent.state === 'archived') return { reason: 'agent-archived', code: 'agent.archived' };
  const { trigger_kind: kind, event_account_id: account } = automation;
  if (kind === 'event' && account !== null && !ctx.accounts.connected(account))
    return { reason: 'integration', code: 'integrations.account_expired' };
  const secret = automation.webhook_secret_ref;
  if (kind === 'webhook' && (secret === null || ctx.secrets.health(secret) === 'missing'))
    return { reason: 'secret', code: 'secret.not_found' };
  if (unconfirmed(automation))
    return { reason: 'needs-confirmation', code: 'automation.needs_confirmation' };
  return null;
}

/** The columns of an automation that starts to fire now and owes nothing from before. */
export function fromNow(
  automation: Pick<AutomationRow, 'trigger_kind' | 'cron' | 'tz'>,
  now: number,
) {
  return { last_scheduled_at: now, next_run_at: nextRun(automation, now) };
}

/** The first cause that still holds becomes the recorded one. The caller reports its error. */
export function enable(
  ctx: AutomationsCtx,
  tx: WriteTx,
  automation: AutomationRow,
  principal: Principal,
): KodaErrorCode | null {
  const cause = standing(ctx, automation);
  if (cause) {
    ctx.pause(tx, automation, cause.reason, principal);
    return cause.code;
  }
  if (automation.enabled === 1) return null;
  const now = ctx.clock.now();
  patchAutomation(tx.conn, automation.id, {
    enabled: 1,
    paused_reason: null,
    paused_on: null,
    consecutive_failures: 0,
    updated_at: now,
    ...fromNow(automation, now),
  });
  tx.afterCommit(() => ctx.turnedOn(automation.id));
  return null;
}
