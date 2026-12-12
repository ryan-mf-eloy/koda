import type { NeedsYouItem } from '@koda/contracts/entities/inbox';
import type { AgentLiveItem } from '@koda/contracts/entities/status';
import { StreamQueue } from '../simulator/stream-queue';
import type { MockContext, MockHandlers } from './types';

/** `agents.live` (L10 §3.3): the items after `after` (or the current states), then live ones. */
async function* agentsLive(
  ctx: MockContext,
  after: number | undefined,
): AsyncGenerator<AgentLiveItem, void, undefined> {
  const queue = new StreamQueue<AgentLiveItem>(ctx.kernel.timers, ctx.signal);
  const off = ctx.sim.live.subscribe((item) => queue.push(item));
  try {
    let sent = after ?? 0;
    for (const item of ctx.sim.live.since(after)) {
      sent = Math.max(sent, item.seq);
      yield item;
    }
    for (;;) {
      // The simulator already holds each agent to one item per 250 ms.
      const items = await queue.next(0);
      if (items === undefined) return;
      for (const item of items) {
        if (item.seq <= sent) continue;
        sent = item.seq;
        yield item;
      }
    }
  } finally {
    off();
  }
}

/** The needs-you rows of the pending approvals (`apr:` keys, L25 §2.4; Q5). */
function needsYou(ctx: MockContext): NeedsYouItem[] {
  return ctx.sim.approvals
    .list()
    .filter((row) => row.state === 'pending')
    .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))
    .map((row) => ({
      key: `apr:${row.id}`,
      reason: 'approval',
      runId: row.runId,
      approvalId: row.id,
      agentId: row.agentId,
      conversationId: row.conversationId,
      taskId: null,
      inboxItemId: null,
      title: {
        key: `inbox.decision.${row.kind}`,
        params: {
          agent: ctx.state.agents.find((agent) => agent.id === row.agentId)?.name ?? '',
          title: row.target ?? row.toolName ?? '',
        },
      },
      href: row.conversationId ? `/chat/${row.conversationId}` : '/inbox',
      pendingSince: row.requestedAt,
      expiresAt: row.expiresAt,
    }));
}

export const liveHandlers: MockHandlers = {
  'agents.live': (input, ctx) =>
    agentsLive(ctx, typeof input.after === 'number' ? input.after : undefined),
  'needsYou.list': (_input, ctx) => ({ items: needsYou(ctx).slice(0, 100), nextCursor: null }),
  'needsYou.count': (_input, ctx) => {
    const rows = needsYou(ctx);
    const oldest = rows[0];
    return { count: rows.length, ...(oldest ? { oldestPendingSince: oldest.pendingSince } : {}) };
  },
};
