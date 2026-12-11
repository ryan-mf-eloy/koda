import type * as z from 'zod';
import type { SearchResult } from '@koda/contracts/entities/search';
import type { Principal } from '@koda/contracts/principal';
import type { SearchQueryInputSchema } from '@koda/contracts/rpc/search';
import type { CommandResult } from '../db';

/**
 * Ports of the search module (L25 §2.1, §3, §5.1). M1 indexes agents and conversations; the other
 * kinds of `search_docs` register their sources at their milestones.
 */

/** `search_docs.kind` values indexed at M1 (L25 §2.1). */
export type SearchDocKind = 'agent' | 'conversation';

/** What an owner returns for one entity (L25 §2.1); times are UTC ms. */
export interface SearchDocument {
  /** ≤ 300 chars (longer is cut). */
  title: string;
  /** ≤ 32 KB (longer is cut). */
  body: string;
  keywords: string;
  parentId: string | null;
  hidden: boolean;
  updatedAt: number;
}

/**
 * An owner's read port (L25 §2.1 `SearchSource.document`). The index follows the change feed:
 * a row of collection `topic` with an `entityId` re-reads `document(entityId)`, and `null` (the
 * entity is gone) removes the document. `entityIds` lists every live entity, for `search.rebuild`.
 * Owners read only their own tables.
 */
export interface SearchSource {
  kind: SearchDocKind;
  /** The change-feed collection of the kind (`agents`, `conversations`; L01 §5.8). */
  topic: string;
  document(entityId: string): SearchDocument | null;
  entityIds(): Iterable<string>;
  /**
   * Entities of this kind whose document reads another collection's entity (a conversation's
   * keywords hold its lead agent's name): a feed row of `topic` re-reads these too. Absent = none.
   */
  dependents?(topic: string, entityId: string): Iterable<string>;
}

/** The registry other modules add their sources to (wired in `core/api/compose.ts`). */
export interface SearchSourceRegistry {
  register(source: SearchSource): void;
}

export type SearchQueryInput = z.output<typeof SearchQueryInputSchema>;

/** The search part of the `search.*` handlers' facade. */
export interface SearchService extends SearchSourceRegistry {
  /**
   * Catches the index up with the change feed (rebuilding it when the feed no longer holds its
   * cursor, or when the registered kinds changed) and follows the feed from then on. Call once,
   * after every source is registered.
   */
  start(): void;
  query(input: SearchQueryInput, principal: Principal): SearchResult;
  /** `search.rebuild`: every document re-read from its source, the FTS tables rebuilt. */
  rebuild(): CommandResult<{ ok: true }>;
  /** Stops following the feed. */
  stop(): void;
}
