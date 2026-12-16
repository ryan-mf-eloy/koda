import type { InboxItem, NeedsYouItem } from '@koda/contracts/entities/inbox';
import type { AgentLiveItem } from '@koda/contracts/entities/status';
import { fail } from '../kernel';
import { StreamQueue } from '../simulator/stream-queue';
import type { MockContext, MockHandlers } from './types';

/**
 * The first items of a stream started from scratch: one per agent that is not archived, as the
 * real Core sends them (L10 §3.3), oldest change first. An agent no run or simulator touched yet
 * gets its first item now, with its stored mood.
 */
function initialItems(ctx: MockContext): AgentLiveItem[] {
  const agents = ctx.state.agents.filter((agent) => agent.state !== 'archived');
  for (const agent of agents) {
    if (!ctx.sim.live.get(agent.id))
      ctx.sim.live.set(agent.id, { mood: agent.mood, activity: null, workingCount: 0 });
  }
  const ids = new Set(agents.map((agent) => agent.id as string));
  return ctx.sim.live
    .snapshot()
    .filter((item) => ids.has(item.agentId))
    .sort((a, b) => a.seq - b.seq);
}

/** `agents.live` (L10 §3.3): the items after `after` (or one per agent), then live ones. */
async function* agentsLive(
  ctx: MockContext,
  after: number | undefined,
): AsyncGenerator<AgentLiveItem, void, undefined> {
  const queue = new StreamQueue<AgentLiveItem>(ctx.kernel.timers, ctx.signal);
  const off = ctx.sim.live.subscribe((item) => queue.push(item));
  try {
    let sent = after ?? 0;
    const first = ctx.sim.live.resumable(after) ? ctx.sim.live.since(after) : initialItems(ctx);
    for (const item of first) {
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

/**
 * The needs-you rows of pending or expired approvals, as the Core projects them (L25 §5.13):
 * an approval that blocks a run shares that run's row (`run:<id>`), any other has its own
 * (`apr:<id>`); the title names the tool (`tool_name ?? target`); the link carries the message.
 */
export function needsYou(ctx: MockContext): NeedsYouItem[] {
  const approvals: NeedsYouItem[] = ctx.sim.approvals
    .visible(ctx.sim.runs.active())
    .map((row): NeedsYouItem => {
      const expired = row.state === 'expired';
      const agent = ctx.state.agents.find((item) => item.id === row.agentId)?.name ?? '';
      return {
        key: row.blocking && row.runId ? `run:${row.runId}` : `apr:${row.id}`,
        reason: expired ? 'expired' : 'approval',
        runId: row.runId,
        approvalId: expired ? null : row.id,
        agentId: row.agentId,
        conversationId: row.conversationId,
        taskId: null,
        inboxItemId: expired ? `inb_${row.id.slice(4)}` : null,
        title: expired
          ? { key: 'inbox.approval_expired', params: { agent } }
          : {
              key: `inbox.decision.${row.kind}`,
              params: { agent, title: row.toolName ?? row.target ?? '' },
            },
        href: !row.conversationId
          ? '/inbox'
          : row.messageId && !expired
            ? `/chat/${row.conversationId}?message=${row.messageId}`
            : `/chat/${row.conversationId}`,
        pendingSince: row.requestedAt,
        expiresAt: expired ? null : row.expiresAt,
      };
    });
  // The idle workers the web demo shows waiting come after the real requests.
  return [...approvals, ...ctx.sim.ambient.needsYou()].sort(
    (a, b) => Date.parse(a.pendingSince) - Date.parse(b.pendingSince) || (a.key < b.key ? -1 : 1),
  );
}

/**
 * One decision per pending approval, replaced on expiry by the run's failure item (L25 §5.2).
 * The bell lists the most recent items first.
 */
export function inboxItems(ctx: MockContext, projection = needsYou(ctx)): InboxItem[] {
  return projection
    .filter((row) => row.approvalId !== null || row.reason === 'expired')
    .map((row): InboxItem => ({
      id: row.inboxItemId ?? `inb_${(row.approvalId ?? '').slice('apr_'.length)}`,
      ...(row.reason === 'expired'
        ? { kind: 'failed' as const, variant: 'approval-expired' as const }
        : { kind: 'decision' as const }),
      title: row.title,
      body: null,
      ...(row.agentId ? { agentId: row.agentId } : {}),
      href: row.href,
      count: 1,
      at: row.pendingSince,
      read: false,
    }))
    .filter(
      (row) => row.kind === 'failed' || (ctx.state.snoozes.get(row.id) ?? 0) <= ctx.kernel.now(),
    )
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? 1 : -1));
}

/** `inbox.latest` count, as the contract defaults and caps it (`rpc/search.ts`). */
const INBOX_LATEST_DEFAULT = 5;
const INBOX_LATEST_MAX = 10;

const NEEDS_YOU_LIMIT_DEFAULT = 50;
const NEEDS_YOU_LIMIT_MAX = 100;

/** The Core's cursor: base64url of `[pendingSince as epoch ms, key]` (`core/inbox/needs-you`). */
function decodeCursor(text: string): [number, string] {
  try {
    const parsed: unknown = JSON.parse(atob(text.replace(/-/g, '+').replace(/_/g, '/')));
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'number' &&
      typeof parsed[1] === 'string'
    )
      return [parsed[0], parsed[1]];
  } catch {
    // fall through
  }
  return fail('rpc.invalid_input', 'cursor');
}

function encodeCursor(row: NeedsYouItem): string {
  return btoa(JSON.stringify([Date.parse(row.pendingSince), row.key]))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** `needsYou.list`: oldest first, `limit` rows (default 50, at most 100), a cursor to the next. */
function listNeedsYou(
  ctx: MockContext,
  input: { limit?: unknown; cursor?: unknown },
): { items: NeedsYouItem[]; nextCursor: string | null } {
  const limit = Math.min(
    typeof input.limit === 'number' ? input.limit : NEEDS_YOU_LIMIT_DEFAULT,
    NEEDS_YOU_LIMIT_MAX,
  );
  let rows = needsYou(ctx);
  if (typeof input.cursor === 'string') {
    const [since, key] = decodeCursor(input.cursor);
    rows = rows.filter((row) => {
      const at = Date.parse(row.pendingSince);
      return at > since || (at === since && row.key > key);
    });
  }
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return { items: page, nextCursor: rows.length > limit && last ? encodeCursor(last) : null };
}

export const liveHandlers: MockHandlers = {
  'agents.live': (input, ctx) =>
    agentsLive(ctx, typeof input.after === 'number' ? input.after : undefined),
  'needsYou.list': (input, ctx) => listNeedsYou(ctx, input),
  'inbox.latest': (input, ctx) =>
    inboxItems(ctx).slice(
      0,
      Math.min(
        typeof input.count === 'number' ? input.count : INBOX_LATEST_DEFAULT,
        INBOX_LATEST_MAX,
      ),
    ),
  'needsYou.count': (_input, ctx) => {
    const rows = needsYou(ctx);
    const oldest = rows[0];
    return { count: rows.length, ...(oldest ? { oldestPendingSince: oldest.pendingSince } : {}) };
  },
};
