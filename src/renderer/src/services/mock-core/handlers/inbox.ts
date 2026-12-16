import { fail, optionalKey, result, str } from '../kernel';
import { paginate } from './lists';
import { inboxItems, needsYou } from './live';
import type { MockContext, MockHandlers } from './types';

const MINUTE = 60_000;
const DEFAULT_SNOOZE = 180 * MINUTE;

function pending(ctx: MockContext, id: string) {
  const approval = ctx.sim.approvals
    .list()
    .find((row) => row.state === 'pending' && `inb_${row.id.slice(4)}` === id);
  if (!approval) fail('rpc.not_found', id);
  return approval;
}

function snooze(input: Record<string, unknown>, ctx: MockContext) {
  const now = ctx.kernel.now();
  const requested =
    typeof input.until === 'string' ? Date.parse(input.until) : now + DEFAULT_SNOOZE;
  const duration = requested - now;
  if (!Number.isFinite(duration) || duration < 15 * MINUTE || duration > 7 * 24 * 60 * MINUTE)
    fail('inbox.snooze_range');
  const id = str(input, 'id');
  const { expiresAt } = pending(ctx, id);
  const until = expiresAt ? Math.min(requested, Date.parse(expiresAt)) : requested;
  ctx.state.snoozes.set(id, until);
  return result({ until: new Date(until).toISOString() }, ctx.kernel.change('inbox', id));
}

// Pending decisions cannot be marked read until answered (L25 §4.1). Unknown ids are ignored.
function mark(path: string) {
  return (input: Record<string, unknown>, ctx: MockContext) =>
    ctx.kernel.once(optionalKey(input), path, () => result({ ok: true }, ctx.kernel.head));
}

export const inboxHandlers: MockHandlers = {
  'inbox.list': (input, ctx) =>
    paginate(
      inboxItems(ctx).filter(
        (row) =>
          input.filter === 'all' || input.filter === 'needs-you' || input.filter === row.kind,
      ),
      input,
      50,
      100,
    ),
  'inbox.counts': (_input, ctx) => {
    const projection = needsYou(ctx);
    const items = inboxItems(ctx, projection);
    const failed = items.filter((row) => row.kind === 'failed').length;
    return { all: items.length, needsYou: projection.length, mentions: 0, finished: 0, failed };
  },
  'inbox.markRead': mark('inbox.markRead'),
  'inbox.markAllRead': mark('inbox.markAllRead'),
  'inbox.snooze': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'inbox.snooze', () => snooze(input, ctx)),
  'inbox.unsnooze': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'inbox.unsnooze', () => {
      const id = str(input, 'id');
      pending(ctx, id);
      if (ctx.state.snoozes.delete(id)) ctx.kernel.change('inbox', id);
      return result({ ok: true }, ctx.kernel.head);
    }),
};
