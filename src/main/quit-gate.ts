import { isActive, type Activity } from '@koda/contracts/host-bridge';

/** L01 §5.5 default drain deadlines. */
export const QUIT_DEADLINE_MS = 15_000;
export const OS_SHUTDOWN_DEADLINE_MS = 5_000;

export type QuitTrigger = 'quit' | 'os-shutdown' | 'last-window-closed';

export type QuitDecision =
  | { kind: 'drain'; reason: 'quit' | 'os-shutdown'; deadlineMs: number }
  /** The three-button dialog: stop agents and quit · keep running in background · cancel. */
  | { kind: 'ask' }
  /** Stay alive with no window (the tray arrives with L25). */
  | { kind: 'stay-alive' }
  /** macOS: closing the last window keeps the app in the dock. */
  | { kind: 'stay-in-dock' };

/**
 * The stay-alive conditions of L01 §5.5 that M1 can know: `active`, or runs queued, held or
 * waiting. Enabled automations (L18), a listening remote server (L24) and host links (L24b) join
 * when those modules land. An unknown activity (Core not running) keeps nothing alive.
 */
export function staysAlive(activity: Activity | undefined): boolean {
  if (!activity) return false;
  return isActive(activity) || activity.queuedRuns + activity.heldRuns + activity.waitingRuns > 0;
}

/** The quit gate of L01 §5.5. `confirmClose` defaults to true when it cannot be read. */
export function decideQuit(input: {
  trigger: QuitTrigger;
  activity: Activity | undefined;
  confirmClose: boolean;
  platform: NodeJS.Platform;
}): QuitDecision {
  const { trigger, activity } = input;
  if (trigger === 'os-shutdown') {
    return { kind: 'drain', reason: 'os-shutdown', deadlineMs: OS_SHUTDOWN_DEADLINE_MS };
  }
  if (trigger === 'last-window-closed') {
    if (staysAlive(activity)) return { kind: 'stay-alive' };
    if (input.platform === 'darwin') return { kind: 'stay-in-dock' };
    return { kind: 'drain', reason: 'quit', deadlineMs: QUIT_DEADLINE_MS };
  }
  if (activity && isActive(activity) && input.confirmClose) return { kind: 'ask' };
  return { kind: 'drain', reason: 'quit', deadlineMs: QUIT_DEADLINE_MS };
}

export type QuitAnswer = 'stop' | 'keep-running' | 'cancel';

/** Buttons of the quit dialog, in order; `cancelId` is the last. */
export const QUIT_BUTTONS: readonly { answer: QuitAnswer; key: string }[] = [
  { answer: 'stop', key: 'shell.quit.stop' },
  { answer: 'keep-running', key: 'shell.quit.keepRunning' },
  { answer: 'cancel', key: 'shell.quit.cancel' },
];

/**
 * `powerMonitor` `shutdown` (Linux, macOS): no dialog, a 5 s drain (L01 §5.5). The event is held
 * with `preventDefault()` so the OS waits for the drain, which then quits the app itself. Electron
 * passes the event although its typings declare a listener without arguments, hence `unknown`.
 */
export function holdOsShutdown(
  event: unknown,
  gate: (trigger: QuitTrigger) => Promise<void>,
): void {
  const held = event as { preventDefault?: unknown } | null | undefined;
  if (typeof held?.preventDefault === 'function')
    (held as { preventDefault(): void }).preventDefault();
  void gate('os-shutdown');
}
