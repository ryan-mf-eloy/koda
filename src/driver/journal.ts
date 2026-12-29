import { INJECTION_WINDOW_MS } from '@koda/contracts/computer-driver';

/** Times of the button events kept. A click is asked about within seconds. */
const MAX_TIMES = 1_024;

/**
 * When the driver injected an event (L23 §5.7). It holds times and nothing else: no key, no text
 * and no place.
 */
export class Journal {
  private buttons: number[] = [];
  private last: number | null = null;

  constructor(private readonly now: () => number) {}

  record(kind: 'button' | 'other'): void {
    const at = this.now();
    this.last = at;
    if (kind !== 'button') return;
    this.buttons.push(at);
    if (this.buttons.length > MAX_TIMES) this.buttons.shift();
  }

  get lastInjectedAt(): number | null {
    return this.last;
  }

  /** A button event within the window around `at`. */
  injectedAt(at: number): boolean {
    return this.buttons.some((time) => Math.abs(time - at) <= INJECTION_WINDOW_MS);
  }
}
