import { isId } from '@koda/contracts/ids';
import type { Logger } from '../kernel';
import type { ChangeFeed, ChangeRow, Db, KernelMeta, WriteTx } from '../db';
import { clearDocuments, rebuildFts, removeDocument, upsertDocument } from './documents';
import type { SearchSource } from './ports';

/**
 * Keeps `search_docs` in step with its sources (L25 §2.1). M1 follows the change feed: every
 * `(topic, entityId)` row of a registered source's collection re-reads that entity's document
 * (a delete row finds `null` and removes it), and so does every entity a source names as its
 * `dependents` of that row, in a write right after the command's commit. The
 * position is `kernel_meta` `search.cursor`; a cursor the feed no longer holds, or a change in the
 * registered kinds or projections (`search.kinds`), rebuilds the index from the sources.
 */

const ARTIFACT_CURSOR = 'search.artifactCursor';
const CURSOR_KEY = 'search.cursor';
const KINDS_KEY = 'search.kinds';
/** Documents per rebuild transaction (L25 §6). */
const REBUILD_BATCH = 500;

export interface IndexerDeps {
  db: Db;
  feed: ChangeFeed;
  meta: KernelMeta;
  logger: Logger;
  sources: () => readonly SearchSource[];
}

export interface Indexer {
  /** Applies the feed rows after the cursor; rebuilds when the cursor is not usable. */
  sync(): void;
  rebuild(): void;
}

export function createIndexer(deps: IndexerDeps): Indexer {
  const { db, feed, meta, logger } = deps;
  let cursor: number | undefined;
  let running = false;

  const kindsKey = () =>
    deps
      .sources()
      .map(({ kind, projectionVersion }) =>
        projectionVersion === undefined ? kind : `${kind}@${projectionVersion}`,
      )
      .sort()
      .join(',');

  const reindex = (tx: WriteTx, source: SearchSource, entityId: string) => {
    try {
      const doc = source.document(entityId);
      if (doc) upsertDocument(tx, source.kind, entityId, doc);
      else removeDocument(tx, source.kind, entityId);
    } catch (error) {
      // One bad entity must not stall the index; the next change to it retries.
      logger.warn('search document failed', { kind: source.kind, error });
    }
  };

  // The feed names the owning agent. The durable event names the individual file, even after
  // its last database row vanished. Catch up in the same transaction as each page of changes.
  const indexArtifacts = (tx: WriteTx, source: SearchSource) => {
    const head = tx.conn.prepare('select coalesce(max(seq),0) from events').pluck().get() as number;
    const start = meta.get(ARTIFACT_CURSOR);
    const rows = tx.conn
      .prepare(
        "select distinct entity_id from events where seq>? and name glob 'artifact.*' and entity_kind='artifact'",
      )
      .all(typeof start === 'number' ? start : 0) as { entity_id: string }[];
    for (const row of rows) if (isId('art', row.entity_id)) reindex(tx, source, row.entity_id);
    meta.set(tx, ARTIFACT_CURSOR, head);
  };

  const rebuild = () => {
    const head = feed.head();
    db.write(clearDocuments);
    for (const source of deps.sources()) {
      let batch: string[] = [];
      const flush = () => {
        const ids = batch;
        batch = [];
        db.write((tx) => ids.forEach((id) => reindex(tx, source, id)));
      };
      for (const id of source.entityIds()) {
        batch.push(id);
        if (batch.length >= REBUILD_BATCH) flush();
      }
      if (batch.length > 0) flush();
    }
    db.write((tx) => {
      rebuildFts(tx);
      meta.set(
        tx,
        ARTIFACT_CURSOR,
        tx.conn.prepare('select coalesce(max(seq),0) from events').pluck().get() as number,
      );
      meta.set(tx, CURSOR_KEY, head);
      meta.set(tx, KINDS_KEY, kindsKey());
    });
    cursor = head;
  };

  const apply = (rows: readonly ChangeRow[], to: number) => {
    const byTopic = new Map(
      deps
        .sources()
        .flatMap((source): [string, SearchSource][] =>
          source.topic === null ? [] : [[source.topic, source]],
        ),
    );
    const work = rows.flatMap((row) => {
      const { entityId } = row;
      if (entityId === null) return [];
      const own = byTopic.get(row.topic);
      const direct = own ? [{ source: own, entityId }] : [];
      const dependent = deps
        .sources()
        .flatMap((source) =>
          source.dependents
            ? [...source.dependents(row.topic, entityId)].map((id) => ({ source, entityId: id }))
            : [],
        );
      return [...direct, ...dependent];
    });
    // Rows of other collections only move the in-memory position; persisting it is not needed:
    // after a restart those rows are read again and still match nothing.
    const artifacts = rows.some((row) => row.topic === 'artifacts')
      ? deps.sources().find((s) => s.kind === 'artifact')
      : undefined;
    const refreshPulls = rows.some((row) => row.topic === 'pulls' && row.entityId === null)
      ? byTopic.get('pulls')
      : undefined;
    if (work.length > 0 || artifacts || refreshPulls) {
      db.write((tx) => {
        if (artifacts) indexArtifacts(tx, artifacts);
        if (refreshPulls) {
          tx.conn.prepare("delete from search_docs where kind='pull'").run();
          for (const key of refreshPulls.entityIds()) reindex(tx, refreshPulls, key);
        }
        for (const { source, entityId } of work) reindex(tx, source, entityId);
        meta.set(tx, CURSOR_KEY, to);
      });
    }
    cursor = to;
  };

  const sync = () => {
    if (running) return;
    running = true;
    try {
      if (cursor === undefined) {
        const stored = meta.get(CURSOR_KEY);
        if (typeof stored !== 'number' || meta.get(KINDS_KEY) !== kindsKey()) {
          rebuild();
          return;
        }
        cursor = stored;
      }
      for (;;) {
        const read = feed.read(cursor);
        if (read.type === 'resync') {
          rebuild();
          return;
        }
        if (read.items.length === 0) return;
        apply(read.items, read.cursor);
      }
    } finally {
      running = false;
    }
  };

  return {
    sync,
    rebuild() {
      if (running) return;
      running = true;
      try {
        rebuild();
      } finally {
        running = false;
      }
    },
  };
}
