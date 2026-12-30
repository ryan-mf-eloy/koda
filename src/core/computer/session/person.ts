import { INJECTION_WINDOW_MS, type DriverPoint } from '@koda/contracts/computer-driver';
import type { Clock } from '../../kernel';
import { movedBy } from '../frames/scale';
import type { InputDriver } from '../ports';

/** Points of the screen (L23 §5.7). */
export const MOVED_POINTS = 24;
/** The idle time of the system counts in whole seconds (R4444). */
const SECOND = 1_000;
/** A hand still leaves the mouse after a click on an answer. */
export const ANSWER_WINDOW_MS = 1_000;
/** A sample is exact only near the change of a second. */
const LATE_MS = 50;

export interface PersonWatch {
  /** The person answered, resumed or gave the screen back: what they did until now is known. */
  reset(): Promise<void>;
  /** After an action of Koda. `target`: where it left the pointer. */
  acted(target: DriverPoint | null): Promise<void>;
  /** Whether the person used the mouse or the keyboard since. Waits at most about a second. */
  touched(pointer: boolean, signal: AbortSignal): Promise<boolean>;
  /** The same between two parts of one action, without a wait. */
  interrupted(): Promise<boolean>;
  stop(): void;
}

/**
 * Finds what the person did with the mouse and the keyboard (L23 §5.7). Koda's own events move the
 * last input too, and the system rounds it to a second, so one look cannot tell a key of the person
 * from an event of Koda in the same second. A look at a full second after Koda's last event can:
 * an idle time below that second means someone else. It runs while the model thinks.
 */
export function createPersonWatch(deps: {
  clock: Clock;
  driver: Pick<InputDriver, 'activity' | 'cursor'>;
  idleSeconds(): Promise<number>;
  scale(): number;
  platform: string;
  onPerson(): void;
}): PersonWatch {
  const { clock, driver } = deps;
  let baseline: DriverPoint | null = null;
  /** Every input until here is Koda's or known. */
  let known = clock.now();
  /** Nobody else did anything until here. */
  let clean: number | null = null;
  let found = false;
  let look: { done: Promise<void>; cancel: () => void } | undefined;

  function person(): true {
    if (!found) {
      found = true;
      deps.onPerson();
    }
    return true;
  }

  function begin(at: number) {
    look?.cancel();
    known = at;
    clean = null;
    found = false;
    const from = known;
    let cancelled = false;
    let cancelTimer: () => void = () => undefined;
    let settle: () => void = () => undefined;
    let fail: (error: unknown) => void = () => undefined;
    const done = new Promise<void>((resolve, reject) => {
      settle = resolve;
      fail = reject;
    });
    done.catch(() => undefined);
    const wait = () => {
      const past = clock.now() - from;
      const seconds = Math.max(1, Math.ceil(past / SECOND));
      cancelTimer = clock.setTimer(from + seconds * SECOND - clock.now(), () => {
        deps.idleSeconds().then((idle) => {
          if (cancelled) return;
          const elapsed = clock.now() - from;
          const full = Math.floor(elapsed / SECOND);
          if (elapsed - full * SECOND > LATE_MS) return wait();
          if (idle < full) person();
          else clean = clock.now();
          settle();
        }, fail);
      });
    };
    wait();
    look = {
      done,
      cancel() {
        cancelled = true;
        cancelTimer();
        settle();
      },
    };
  }

  const moved = async () => {
    const at = await driver.cursor();
    return (
      at !== null &&
      baseline !== null &&
      movedBy(baseline, at, deps.scale(), deps.platform) > MOVED_POINTS
    );
  };

  /** The latest moment at which the last input can have been. */
  const lastInput = async () => clock.now() - (await deps.idleSeconds()) * SECOND;

  return {
    async reset() {
      begin(clock.now() + ANSWER_WINDOW_MS);
      baseline = await driver.cursor();
    },
    async acted(target) {
      const { lastInjectedAt, cursor } = await driver.activity();
      baseline = target ?? cursor ?? baseline;
      const at = (lastInjectedAt ?? 0) + INJECTION_WINDOW_MS;
      if (at > known) begin(at);
    },
    async touched(pointer, signal) {
      if (found) return true;
      if (pointer && (await moved())) return person();
      const abort = new Promise<void>((resolve) => {
        if (signal.aborted) resolve();
        else signal.addEventListener('abort', () => resolve(), { once: true });
      });
      // `begin` replaces the look when the baseline is new.
      for (let current = look; current; current = look === current ? undefined : look) {
        try {
          await Promise.race([current.done, abort]);
        } catch (error) {
          // The next action looks again.
          if (look === current) begin(known);
          throw error;
        }
      }
      if (signal.aborted) return false;
      if (found) return true;
      if (clean !== null && (await lastInput()) > clean) return person();
      return pointer && (await moved()) ? person() : false;
    },
    async interrupted() {
      if (found || (await moved())) return person();
      // The whole second before the last input is later than the last event of Koda.
      const { lastInjectedAt } = await driver.activity();
      const own = Math.max(known, (lastInjectedAt ?? 0) + INJECTION_WINDOW_MS);
      return (await lastInput()) - SECOND > own ? person() : false;
    },
    stop: () => look?.cancel(),
  };
}
