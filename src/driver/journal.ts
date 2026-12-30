import { INJECTION_WINDOW_MS } from '@koda/contracts/computer-driver';

/** Times of the button events kept. A click is asked about within seconds. */
const MAX_TIMES = 1_024;

/** The clock of the day, which the time service or the person can set, and one that nobody sets. */
export interface JournalClock {
  now(): number;
  monotonic(): number;
}

/**
 * When the driver injected an event (L23 §5.7). It holds times and nothing else: no key, no text
 * and no place.
 */
export class Journal {
  private buttons: { wall: number; mono: number }[] = [];
  private last: number | null = null;

  constructor(private readonly clock: JournalClock) {}

  record(kind: 'button' | 'other'): void {
    const mono = this.clock.monotonic();
    this.last = mono;
    if (kind !== 'button') return;
    this.buttons.push({ wall: this.clock.now(), mono });
    if (this.buttons.length > MAX_TIMES) this.buttons.shift();
  }

  /** As a time of the day, counted back from now. */
  get lastInjectedAt(): number | null {
    return this.last === null ? null : this.clock.now() - (this.clock.monotonic() - this.last);
  }

  /**
   * A button event within the window around `at`, a time of the day. The clock can be set before or
   * after the page told it, so a match on one of the two clocks is enough (R5204).
   */
  injectedAt(at: number): boolean {
    const mono = this.clock.monotonic() - (this.clock.now() - at);
    const near = (a: number, b: number) => Math.abs(a - b) <= INJECTION_WINDOW_MS;
    return this.buttons.some((event) => near(event.wall, at) || near(event.mono, mono));
  }
}
