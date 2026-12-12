import { AGENT_EXTRAS_SERVED } from '@/services';

/**
 * How many memories an agent screen may print: the length of the list, or null while the list has
 * no source (the desktop build until L11, M4: the Core's `counts.memory` is a literal 0 there).
 * A null is shown as "—" or left out, never as "0" (AGENTS.md rule 12).
 */
export function knownMemoryCount(memory: readonly unknown[]): number | null {
  return AGENT_EXTRAS_SERVED || memory.length > 0 ? memory.length : null;
}

/** "3 memories", or "—" while the count is unknown. */
export function memoryCountLabel(
  t: (key: string, options?: Record<string, unknown>) => string,
  memory: readonly unknown[],
): string {
  const count = knownMemoryCount(memory);
  return count === null ? '—' : t('memory.count', { count });
}
