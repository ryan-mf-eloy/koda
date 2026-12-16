import { isDeepStrictEqual } from 'node:util';
import type { StatusSnapshotEntity, StatusWatchItem } from '@koda/contracts/entities/status';
import { isRemotePrincipal, type Principal } from '@koda/contracts/principal';
import type { TodayUsage } from '@koda/contracts/entities/usage';
import type { ChangeFeed } from '../db';
import {
  KodaError,
  Waker,
  type CancelTimer,
  type DomainBus,
  type EventBus,
  type KernelEvents,
  type Logger,
} from '../kernel';
import { assembleSnapshot, forPrincipal, type SnapshotSources } from './snapshot';
import type { StatusStream } from './ports';

/**
 * The status stream (L22 §3.2, §5.7): `status.snapshot`, `status.watch`, `setFocus` and
 * `setVisibility`. Changes are recomputed at most once per 250 ms for everyone (4 patches/s per
 * client), a hidden client gets at most one patch per 5 s except `needsYou` and `guardrails`
 * (within 250 ms). At most 16 streams, 8 per principal, and remote principals together at most 12,
 * so a paired device can never take the desktop's last slots (adv-m3 renderer #12). Latest value
 * wins for a slow reader. While anyone watches, a timer at the next local midnight rolls "today"
 * over on an idle Core (adv-m3 renderer #10).
 *
 * Idle Core: the feed and usage handlers exist only while a stream is open, no timer runs without
 * a pending change, and nothing is sampled (the process probe is M8; those fields are `null`).
 */

export const STATUS_COALESCE_MS = 250;
export const HIDDEN_PATCH_MS = 5_000;
export const MAX_SUBSCRIBERS = 16;
export const MAX_PER_PRINCIPAL = 8;
/** Slots only this computer's windows (and the tray) can take. */
export const LOCAL_RESERVED = 4;
const TODAY_MAX_AGE_MS = 1_000;
const MAX_CLIENT_STATES = 64;
const URGENT: readonly (keyof StatusSnapshotEntity)[] = ['needsYou', 'guardrails'];

export interface Focus {
  conversationId?: string | undefined;
  worktreeId?: string | undefined;
}

interface ClientState {
  visible: boolean;
  focused: boolean;
  focus: Focus;
  /** The Memory popover (local clients only); the process sampler that reads it is M8's. */
  detail: 'memory' | null;
}

interface Sub {
  clientId: string;
  principal: Principal;
  push(item: StatusWatchItem): void;
  sent: StatusSnapshotEntity | null;
  seq: number;
  /** When a non-urgent change last reached this client while it was hidden. */
  hiddenSentAt: number;
}

export interface StatusDeps extends SnapshotSources {
  feed: ChangeFeed;
  bus: EventBus<KernelEvents>;
  domainBus: DomainBus;
  logger: Logger;
  /** The local day changed while someone watched (compose appends the `usage` feed row). */
  onDayChanged?: () => void;
}

export interface Status extends StatusStream {
  /** `status.snapshot` for a principal. */
  view(principal: Principal): StatusSnapshotEntity;
  /** `status.watch`: `full` first, then patches; ends when `signal` aborts. */
  watch(options: {
    clientId: string;
    principal: Principal;
    focus?: Focus | undefined;
    visible: boolean;
    focused: boolean;
    signal: AbortSignal;
  }): AsyncGenerator<StatusWatchItem>;
  setFocus(clientId: string, focus: Focus): void;
  setVisibility(
    clientId: string,
    principal: Principal,
    state: { visible: boolean; focused: boolean; detail?: 'memory' | null | undefined },
  ): void;
  subscribers(): number;
  stop(): void;
}

export function createStatus(deps: StatusDeps): Status {
  const { clock } = deps;
  const subs = new Set<Sub>();
  const clients = new Map<string, ClientState>();
  let offHandlers: (() => void)[] = [];
  let timer: CancelTimer | undefined;
  /** The 5 s flush of a hidden client's held changes; separate so a new change is not blocked. */
  let heldTimer: CancelTimer | undefined;
  /** The next local midnight (only while a stream is open). */
  let dayTimer: CancelTimer | undefined;
  let dayEnd: number | undefined;
  let lastDispatchAt = Number.NEGATIVE_INFINITY;
  let usageDirty = true;
  let cached: { at: number; value: TodayUsage } | undefined;
  let internal = 0;

  const state = (clientId: string): ClientState => {
    let found = clients.get(clientId);
    if (!found) {
      if (clients.size >= MAX_CLIENT_STATES) {
        const oldest = clients.keys().next();
        if (!oldest.done) clients.delete(oldest.value);
      }
      found = { visible: true, focused: true, focus: {}, detail: null };
      clients.set(clientId, found);
    }
    return found;
  };

  // `usage.today` at most once per second (L22 §8), and at once after `usage.recorded`.
  const sources: SnapshotSources = {
    ...deps,
    today: {
      today() {
        const now = clock.now();
        if (offHandlers.length > 0 && cached && !usageDirty && now - cached.at < TODAY_MAX_AGE_MS) {
          return cached.value;
        }
        usageDirty = false;
        cached = { at: now, value: deps.today.today() };
        return cached.value;
      },
    },
  };
  const base = () => assembleSnapshot(sources);

  function dispatch(): void {
    timer?.();
    timer = undefined;
    heldTimer?.();
    heldTimer = undefined;
    if (subs.size === 0) return;
    const now = clock.now();
    lastDispatchAt = now;
    if (dayEnd !== undefined && now >= dayEnd) armDay();
    const snapshot = base();
    let heldUntil: number | null = null;
    for (const sub of subs) {
      const view = forPrincipal(snapshot, sub.principal);
      if (!sub.sent) {
        sub.sent = view;
        sub.push({ seq: ++sub.seq, full: view });
        continue;
      }
      const sent = sub.sent;
      const changed = (Object.keys(view) as (keyof StatusSnapshotEntity)[]).filter(
        (key) => !isDeepStrictEqual(view[key], sent[key]),
      );
      if (changed.length === 0) continue;
      let send = changed;
      if (!state(sub.clientId).visible) {
        const due = sub.hiddenSentAt + HIDDEN_PATCH_MS;
        if (now < due) {
          send = changed.filter((key) => URGENT.includes(key));
          if (send.length < changed.length) heldUntil = Math.min(heldUntil ?? due, due);
        } else {
          sub.hiddenSentAt = now;
        }
      }
      if (send.length === 0) continue;
      const next: StatusSnapshotEntity = { ...sent };
      const patch: Partial<StatusSnapshotEntity> = {};
      const copy = <K extends keyof StatusSnapshotEntity>(key: K): void => {
        next[key] = view[key];
        patch[key] = view[key];
      };
      for (const key of send) copy(key);
      sub.sent = next;
      sub.push({ seq: ++sub.seq, patch });
    }
    if (heldUntil !== null) heldTimer = clock.setTimer(Math.max(0, heldUntil - now), dispatch);
  }

  /** A change happened: recompute now when the 250 ms window is open, else when it closes. */
  function dirty(): void {
    if (subs.size === 0 || timer) return;
    const wait = lastDispatchAt + STATUS_COALESCE_MS - clock.now();
    if (wait <= 0) {
      try {
        dispatch();
      } catch (error) {
        deps.logger.warn('status dispatch failed', { error });
      }
    } else {
      timer = clock.setTimer(wait, () => {
        try {
          dispatch();
        } catch (error) {
          deps.logger.warn('status dispatch failed', { error });
        }
      });
    }
  }

  /** Recompute from wall time: a duration timer may still be pending when the host wakes. */
  function armDay(): boolean {
    const now = clock.now();
    const changed = dayEnd !== undefined && dayEnd <= now;
    dayTimer?.();
    dayEnd = deps.today.dayEndsAt?.();
    dayTimer =
      dayEnd === undefined ? undefined : clock.setTimer(Math.max(1, dayEnd - now), wakeDay);
    if (!changed) return false;
    usageDirty = true;
    try {
      deps.onDayChanged?.();
    } catch (error) {
      deps.logger.warn('day change not published', { error });
    }
    return true;
  }

  function wakeDay(): void {
    if (!armDay()) return;
    // A coalescing timer armed before sleep can also be overdue.
    timer?.();
    timer = undefined;
    dirty();
  }

  function attach(): void {
    armDay();
    offHandlers = [
      // Every module that changes a source (runs, approvals, inbox, kill switch) appends to the
      // feed in the same transaction.
      deps.bus.on('feed.appended', dirty),
      deps.bus.on('power.resumed', wakeDay),
      deps.domainBus.on('usage.recorded', () => {
        usageDirty = true;
        dirty();
      }),
    ];
  }

  function admit(principal: Principal): void {
    const all = [...subs];
    const own = all.filter((s) => s.principal === principal).length;
    const remote = all.filter((s) => isRemotePrincipal(s.principal)).length;
    const full =
      own >= MAX_PER_PRINCIPAL ||
      all.length >= MAX_SUBSCRIBERS ||
      (isRemotePrincipal(principal) && remote >= MAX_SUBSCRIBERS - LOCAL_RESERVED);
    if (full) throw new KodaError('status.too_many_subscribers');
  }

  function open(sub: Sub): () => void {
    admit(sub.principal);
    if (subs.size === 0) attach();
    subs.add(sub);
    dispatch();
    return () => {
      subs.delete(sub);
      // A client's window state goes with its last stream (adv-m3 renderer #20).
      if (![...subs].some((s) => s.clientId === sub.clientId)) clients.delete(sub.clientId);
      if (subs.size > 0) return;
      dayTimer?.();
      dayTimer = undefined;
      dayEnd = undefined;
      for (const off of offHandlers) off();
      offHandlers = [];
      timer?.();
      timer = undefined;
      heldTimer?.();
      heldTimer = undefined;
      cached = undefined;
      usageDirty = true;
    };
  }

  return {
    snapshot: () => base(),
    view: (principal) => forPrincipal(base(), principal),
    subscribe(onItem) {
      internal += 1;
      const clientId = `internal:${internal}`;
      const sub: Sub = {
        clientId,
        principal: 'local-desktop',
        push: onItem,
        sent: null,
        seq: 0,
        hiddenSentAt: Number.NEGATIVE_INFINITY,
      };
      const close = open(sub);
      return { unsubscribe: close };
    },
    async *watch(options) {
      if (options.signal.aborted) return;
      const known = state(options.clientId);
      known.visible = options.visible;
      known.focused = options.focused;
      if (options.focus) known.focus = options.focus;
      const waker = new Waker<'item'>(clock);
      let mailbox: { seq: number; full?: StatusSnapshotEntity; patch: Record<string, unknown> } = {
        seq: 0,
        patch: {},
      };
      let ready = false;
      const sub: Sub = {
        clientId: options.clientId,
        principal: options.principal,
        push(item) {
          ready = true;
          mailbox.seq = item.seq;
          if ('full' in item) mailbox = { seq: item.seq, full: item.full, patch: {} };
          else if (mailbox.full) mailbox.full = Object.assign({}, mailbox.full, item.patch);
          else mailbox.patch = { ...mailbox.patch, ...item.patch };
          waker.notify('item');
        },
        sent: null,
        seq: 0,
        hiddenSentAt: clock.now(),
      };
      const close = open(sub);
      try {
        while (!options.signal.aborted) {
          if (!ready) {
            if ((await waker.wait(null, options.signal)) === 'abort') break;
            continue;
          }
          const { seq, full, patch } = mailbox;
          mailbox = { seq, patch: {} };
          ready = false;
          if (full) yield { seq, full };
          else yield { seq, patch: patch as Partial<StatusSnapshotEntity> };
        }
      } finally {
        close();
      }
    },
    setFocus(clientId, focus) {
      state(clientId).focus = focus;
    },
    setVisibility(clientId, principal, next) {
      const known = state(clientId);
      const becameVisible = next.visible && !known.visible;
      known.visible = next.visible;
      known.focused = next.focused;
      // `detail` is honoured for local clients only (L22 §3.2).
      if (next.detail !== undefined && principal === 'local-desktop') known.detail = next.detail;
      if (becameVisible) dirty();
    },
    subscribers: () => subs.size,
    stop() {
      dayTimer?.();
      dayTimer = undefined;
      dayEnd = undefined;
      for (const off of offHandlers) off();
      offHandlers = [];
      timer?.();
      timer = undefined;
      heldTimer?.();
      heldTimer = undefined;
      subs.clear();
    },
  };
}
