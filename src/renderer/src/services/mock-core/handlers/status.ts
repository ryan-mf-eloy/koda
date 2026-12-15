import type { StatusSnapshotEntity, StatusWatchItem } from '@koda/contracts/entities/status';
import { optionalKey, result } from '../kernel';
import { StreamQueue } from '../simulator/stream-queue';
import type { MockContext, MockHandlers } from './types';

/** L22 §3.2: changes are recomputed at most once per 250 ms for everyone (as the Core does). */
export const STATUS_COALESCE_MS = 250;

type Field = keyof StatusSnapshotEntity;

/** The top-level fields whose value changed (L22 §3.2 patches carry whole fields). */
function diff(
  before: StatusSnapshotEntity,
  after: StatusSnapshotEntity,
): Partial<StatusSnapshotEntity> {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(after) as Field[]) {
    if (key === 'sampledAt') continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) patch[key] = after[key];
  }
  return patch as Partial<StatusSnapshotEntity>;
}

/** `status.watch`: a `full` snapshot, then patches at most every 250 ms, heartbeats between. */
async function* watch(ctx: MockContext): AsyncGenerator<StatusWatchItem, void, undefined> {
  const queue = new StreamQueue<true>(ctx.kernel.timers, ctx.signal);
  const off = ctx.kernel.onChange(() => queue.push(true));
  let seq = 0;
  try {
    let last = ctx.sim.status.snapshot();
    seq += 1;
    yield { seq, full: last };
    for (;;) {
      const changes = await queue.next(STATUS_COALESCE_MS);
      if (changes === undefined) return;
      if (changes.length === 0) continue;
      const next = ctx.sim.status.snapshot();
      const patch = diff(last, next);
      last = next;
      if (Object.keys(patch).length === 0) continue;
      seq += 1;
      yield { seq, patch };
    }
  } finally {
    off();
  }
}

const ok = { ok: true } as const;

export const statusHandlers: MockHandlers = {
  'status.snapshot': (_input, ctx) => ctx.sim.status.snapshot(),
  'status.watch': (_input, ctx) => watch(ctx),
  'status.setFocus': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'status.setFocus', () => result(ok, ctx.kernel.head)),
  // The idle simulator rests while the window is hidden, as the old renderer simulator did.
  'status.setVisibility': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'status.setVisibility', () => {
      ctx.sim.setHidden(input.visible === false);
      return result(ok, ctx.kernel.head);
    }),
};
