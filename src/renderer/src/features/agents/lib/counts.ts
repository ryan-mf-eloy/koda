import { AGENT_EXTRAS_SERVED } from '@/services';

export function hasAgentCollection(items: readonly unknown[]) {
  return AGENT_EXTRAS_SERVED || items.length > 0;
}

/**
 * How many memories an agent screen may print: the length of the list, or null while the list has
 * no source (the desktop build until L11, M4: the Core's `counts.memory` is a literal 0 there).
 * A null is shown as "—" or left out, never as "0" (AGENTS.md rule 12).
 */
export function knownMemoryCount(memory: readonly unknown[]): number | null {
  return hasAgentCollection(memory) ? memory.length : null;
}

/** The text of a count that may be unknown: `format` for a known one, "—" for an unknown one. */
export function countText(count: number | null, format: (count: number) => string): string {
  return count === null ? '—' : format(count);
}

/** A total, or null when one of its parts is unknown: a partial sum would read as the whole. */
export function knownSum(parts: readonly (number | null)[]): number | null {
  return parts.reduce<number | null>(
    (sum, part) => (sum === null || part === null ? null : sum + part),
    0,
  );
}
