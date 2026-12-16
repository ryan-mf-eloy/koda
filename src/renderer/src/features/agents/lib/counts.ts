import { AGENT_EXTRAS_SERVED } from '@/services';

/**
 * How many memories an agent screen may print: the length of the list, or null while the list has
 * no source (the desktop build until L11, M4: the Core's `counts.memory` is a literal 0 there).
 * A null is shown as "—" or left out, never as "0" (AGENTS.md rule 12).
 */
export function knownMemoryCount(memory: readonly unknown[]): number | null {
  return AGENT_EXTRAS_SERVED || memory.length > 0 ? memory.length : null;
}

/** The text of a count that may be unknown: `format` for a known one, "—" for an unknown one. */
export function countText(count: number | null, format: (count: number) => string): string {
  return count === null ? '—' : format(count);
}
