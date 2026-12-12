import { create } from 'zustand';

/**
 * Undo for answers the Core takes once (L06 §5.11.1, L09 §5.8: the first answer wins). An answer to
 * a decision, an approval or a form is *held* for the undo window and sent when the window closes,
 * or sooner when the person leaves (`flushHeldAnswers`): an answer is never dropped. Undo inside the
 * window cancels the send and the request is exactly as it was.
 *
 * Never hold a secret: a Secure Form answers at once, and a form with a secret field is not held.
 */

/** How long the answer waits: the toast duration of the app (5 s). */
export const UNDO_WINDOW_MS = 5_000;

export type AnswerPhase = 'held' | 'sending' | 'sent';

export interface AnswerEntry<V = unknown> {
  phase: AnswerPhase;
  /** What the person chose, kept so every view of the request can show it. */
  value: V;
}

interface Commit {
  run: () => Promise<boolean>;
  timer: number;
}

interface DeferredState {
  entries: Record<string, AnswerEntry>;
}

const useDeferred = create<DeferredState>()(() => ({ entries: {} }));
const commits = new Map<string, Commit>();
let guarded = false;

function setEntry(key: string, entry: AnswerEntry | undefined) {
  useDeferred.setState((state) => {
    const entries = { ...state.entries };
    if (entry) entries[key] = entry;
    else delete entries[key];
    return { entries };
  });
}

/** Sends one held answer now: `sending` until the Core takes or refuses it. */
async function commit(key: string): Promise<void> {
  const held = commits.get(key);
  const entry = useDeferred.getState().entries[key];
  if (!held || !entry) return;
  window.clearTimeout(held.timer);
  commits.delete(key);
  setEntry(key, { ...entry, phase: 'sending' });
  let accepted = false;
  try {
    accepted = await held.run();
  } finally {
    // Refused (answered elsewhere, expired…): the request is back as the Core has it.
    setEntry(key, accepted ? { ...entry, phase: 'sent' } : undefined);
  }
}

/** The page is going away: send what waits, now (best effort, never drop). */
function guard() {
  if (guarded || typeof window === 'undefined') return;
  guarded = true;
  const leave = () => void flushHeldAnswers();
  window.addEventListener('pagehide', leave);
  window.addEventListener('beforeunload', leave);
}

/**
 * Holds an answer for the undo window. `send` resolves `true` once the Core took the answer.
 * Answering a request again while it is held replaces the held answer.
 */
export function holdAnswer<V>(
  key: string,
  value: V,
  send: () => Promise<boolean>,
  windowMs: number = UNDO_WINDOW_MS,
): void {
  guard();
  const previous = commits.get(key);
  if (previous) window.clearTimeout(previous.timer);
  const timer = window.setTimeout(() => void commit(key), windowMs);
  commits.set(key, { run: send, timer });
  setEntry(key, { phase: 'held', value });
}

/** Cancels a held answer (Undo, Edit). False when it is no longer held: it has gone to the Core. */
export function undoHeldAnswer(key: string): boolean {
  const held = commits.get(key);
  if (!held) return false;
  window.clearTimeout(held.timer);
  commits.delete(key);
  setEntry(key, undefined);
  return true;
}

/**
 * Forgets a held answer without sending it: the request changed under it (it expired, or another
 * window answered), so the real state is shown instead.
 */
export const dropHeldAnswer = undoHeldAnswer;

/** Sends every held answer now (navigation, another message, the window unloading). */
export async function flushHeldAnswers(): Promise<void> {
  await Promise.all([...commits.keys()].map((key) => commit(key)));
}

/** The answer state of a request, or undefined when nothing was answered through the screen. */
export function useAnswerEntry<V = unknown>(key: string): AnswerEntry<V> | undefined {
  return useDeferred((state) => state.entries[key]) as AnswerEntry<V> | undefined;
}

/** The same, read outside React. */
export function answerEntry<V = unknown>(key: string): AnswerEntry<V> | undefined {
  return useDeferred.getState().entries[key] as AnswerEntry<V> | undefined;
}

/** Every request with an answer on its way (held, sending or sent). */
export function useAnswerEntries(): Record<string, AnswerEntry> {
  return useDeferred((state) => state.entries);
}

/** Test hook: forgets every entry and timer. */
export function resetAnswers(): void {
  for (const { timer } of commits.values()) window.clearTimeout(timer);
  commits.clear();
  useDeferred.setState({ entries: {} });
}
