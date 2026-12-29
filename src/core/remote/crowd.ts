/**
 * Strangers that wait. The list has a limit, and a new one always gets in: it takes the place of the
 * oldest of the source that holds the most places. So a flood of silent sockets pushes itself out,
 * and a device that connects needs its place only for a moment (L24 §7).
 */
export interface Crowd {
  /** `drop` closes the stranger. The result takes it off the list, once it is known or gone. */
  enter(source: string | null, drop: () => void): () => void;
  readonly size: number;
}

export function createCrowd(limit: number): Crowd {
  const waiting = new Set<{ source: string; drop: () => void }>();
  function pushOut(): void {
    const counts = new Map<string, number>();
    for (const { source } of waiting) counts.set(source, (counts.get(source) ?? 0) + 1);
    const most = Math.max(...counts.values());
    for (const one of waiting) {
      if (counts.get(one.source) !== most) continue;
      waiting.delete(one);
      one.drop();
      return;
    }
  }
  return {
    enter(source, drop) {
      if (waiting.size >= limit) pushOut();
      const one = { source: source ?? '', drop };
      waiting.add(one);
      return () => void waiting.delete(one);
    },
    get size() {
      return waiting.size;
    },
  };
}
