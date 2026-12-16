import { setImmediate as yieldTurn } from 'node:timers/promises';
import { activate, indexBatch, pending } from './indexing';
import { day, drop, notify, spaces, type Space } from './spaces';
import type { EmbeddingDeps } from './runtime-ports';

export function backfill(d: EmbeddingDeps, usable: (s: Space) => boolean) {
  let running: Promise<void> | undefined;
  let requested = false;
  let stopped = false;
  let work = new AbortController();
  let retry: (() => void) | undefined;
  let expiry: (() => void) | undefined;
  let maintenance: (() => void) | undefined;
  const failures = new Map<string, number>();

  function expire() {
    expiry?.();
    const retired = spaces(d.db.conn).filter((s) => s.retiredAt !== null);
    let next = Infinity;
    for (const s of retired) {
      const due = s.retiredAt! + day - d.clock.now();
      if (due <= 0) d.db.write((tx) => drop(d, tx, s));
      else next = Math.min(next, due);
    }
    if (Number.isFinite(next)) expiry = d.clock.setTimer(Math.min(next, day), expire);
  }
  function weekly() {
    d.db.write((tx) => {
      tx.conn
        .prepare('DELETE FROM embedding_cache WHERE last_used_at<?')
        .run(d.clock.now() - 30 * day);
      for (const fts of ['memories_fts', 'knowledge_chunks_fts']) {
        try {
          tx.conn.exec(`INSERT INTO ${fts}(${fts},rank) VALUES('integrity-check',1)`);
        } catch {
          tx.conn.exec(`INSERT INTO ${fts}(${fts}) VALUES('rebuild')`);
        }
      }
    });
    failures.clear();
    wake();
    maintenance = d.clock.setTimer(7 * day, weekly);
  }
  function defer(s: Space) {
    const count = (failures.get(s.id) ?? 0) + 1;
    failures.set(s.id, count);
    if (s.state === 'building' && count >= 3) {
      d.db.write((tx) => {
        drop(d, tx, s);
        notify(d, tx);
      });
      failures.delete(s.id);
      return;
    }
    if (count <= 6)
      retry ??= d.clock.setTimer(600000, () => {
        retry = undefined;
        wake();
      });
  }
  async function step(s: Space, signal: AbortSignal) {
    try {
      const batch = pending(d.db.conn, s);
      if (!batch.length) {
        if (s.state === 'building') {
          activate(d, s);
          expire();
        }
        return;
      }
      if (await indexBatch(d, s, batch, signal)) {
        failures.delete(s.id);
        requested = true;
      } else if (!signal.aborted && s.state === 'active') defer(s);
    } catch {
      if (!signal.aborted) defer(s);
    }
  }
  async function loop() {
    while (requested && !stopped) {
      await yieldTurn();
      if (stopped) return;
      requested = false;
      const signal = work.signal;
      for (const s of spaces(d.db.conn)) {
        if (signal.aborted) break;
        if (s.state === 'retired' || s.reason || !usable(s) || (failures.get(s.id) ?? 0) > 6)
          continue;
        await step(s, signal);
      }
    }
  }
  function wake() {
    if (stopped) return;
    requested = true;
    running ??= loop().finally(() => {
      running = undefined;
      if (requested) wake();
    });
  }
  return {
    wake,
    expire,
    start() {
      expire();
      maintenance = d.clock.setTimer(7 * day, weekly);
      wake();
    },
    switch() {
      work.abort();
      work = new AbortController();
      expire();
      wake();
    },
    async idle() {
      while (running) await running;
    },
    async close() {
      stopped = true;
      work.abort();
      expiry?.();
      retry?.();
      maintenance?.();
      await running;
    },
  };
}
