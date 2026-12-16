import type { SessionCursor } from '@koda/contracts/entities/message';
import type { RunLiveFacts, RunView } from '@koda/contracts/entities/session';
import type { SessionDeltaItem, SessionStreamItem } from '@koda/contracts/entities/session-events';
import type { MockApprovals } from './approvals';
import { isTerminal } from './runs';
import type { ConversationLog, MockSessions } from './sessions';
import { StreamQueue } from './stream-queue';
import type { Timers } from '../../transport/types';

/** L01 §5.12: session streams coalesce adjacent deltas within 16 ms. */
export const SESSION_COALESCE_MS = 16;

/** L06 §5.14 run facts (`runs.liveFacts`, `live.snapshot`). */
export function liveFacts(
  log: ConversationLog,
  run: RunView,
  approvals: MockApprovals,
): RunLiveFacts {
  const open = [...run.steps].reverse().find((step) => step.endedAt === null);
  const pending = approvals.pendingFor(run.id);
  return {
    runId: run.id,
    conversationId: run.conversationId,
    state: run.state,
    openStep: open?.kind ?? null,
    streamingText: run.state === 'running' && log.streaming.size > 0,
    hasUnknownStep: false,
    request: pending
      ? {
          key: 'agent.activity.waiting',
          params: { title: pending.target ?? pending.toolName ?? '' },
        }
      : null,
    activity:
      open?.kind === 'tool' && open.toolName
        ? { key: 'tool.activity.using', params: { tool: open.toolName } }
        : null,
    endedAt: run.endedAt,
  };
}

/** Merges adjacent deltas of one block (L06 §8 "Engine → stream"). */
export function coalesceDeltas(items: SessionStreamItem[]): SessionStreamItem[] {
  const out: SessionStreamItem[] = [];
  for (const item of items) {
    const last = out[out.length - 1];
    if (
      item.kind === 'delta' &&
      last?.kind === 'delta' &&
      last.messageId === item.messageId &&
      last.blockIndex === item.blockIndex &&
      last.channel === item.channel &&
      last.offset + last.text.length === item.offset
    ) {
      out[out.length - 1] = { ...last, text: last.text + item.text, afterSeq: item.afterSeq };
      continue;
    }
    out.push(item);
  }
  return out;
}

/**
 * `sessions.events` of the mock Core (L06 §5.2): subscribe first, replay the persisted events after
 * the cursor, send a `live.snapshot` of streaming text and open runs, then the live items with
 * deltas coalesced per 16 ms; a heartbeat every 15 s.
 */
export async function* sessionEvents(
  sessions: MockSessions,
  approvals: MockApprovals,
  timers: Timers,
  conversationId: string,
  after: SessionCursor | undefined,
  signal?: AbortSignal,
): AsyncGenerator<SessionStreamItem, void, undefined> {
  const log = sessions.log(conversationId);
  const queue = new StreamQueue<SessionStreamItem>(timers, signal);
  const listener = (item: SessionStreamItem) => queue.push(item);
  log.listeners.add(listener);
  try {
    let from = 0;
    if (after && after.sessionId !== log.sessionId) {
      yield {
        kind: 'session.switched',
        fromSessionId: after.sessionId,
        toSessionId: log.sessionId,
        reason: log.reason,
      };
    } else if (after) {
      if (after.seq > log.events.length) {
        yield { kind: 'resync', head: { sessionId: log.sessionId, seq: log.events.length } };
        return;
      }
      from = after.seq;
    }
    const replay = log.events.filter((item) => item.seq > from);
    yield* replay;
    let sent = replay[replay.length - 1]?.seq ?? from;
    const snapshotAt = new Map<string, number>();
    const open = log.runs.filter((run) => !isTerminal(run));
    if (open.length > 0 || log.streaming.size > 0) {
      const streaming = [...log.streaming.values()];
      for (const block of streaming) snapshotAt.set(block.messageId, block.text.length);
      yield {
        kind: 'live.snapshot',
        asOf: { sessionId: log.sessionId, seq: sent },
        runs: open.slice(0, 32).map((run) => liveFacts(log, run, approvals)),
        streaming: streaming.slice(0, 32),
      };
    }
    for (;;) {
      const items = await queue.next(SESSION_COALESCE_MS);
      if (items === undefined) return;
      if (items.length === 0) {
        yield { kind: 'heartbeat', at: new Date(timers.now()).toISOString() };
        continue;
      }
      for (const item of coalesceDeltas(items)) {
        if (item.kind === 'event') {
          if (item.seq <= sent && item.sessionId === log.sessionId) continue;
          sent = item.seq;
        }
        if (item.kind === 'session.switched') sent = 0;
        if (item.kind === 'delta' && covered(item, snapshotAt)) continue;
        yield item;
      }
    }
  } finally {
    log.listeners.delete(listener);
  }
}

/** A delta the live snapshot already holds (L06 §5.2 step 4). */
function covered(item: SessionDeltaItem, snapshotAt: Map<string, number>): boolean {
  const at = snapshotAt.get(item.messageId);
  return at !== undefined && item.offset + item.text.length <= at;
}
