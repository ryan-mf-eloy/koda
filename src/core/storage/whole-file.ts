import type { Db, ReadDefinition, ReaderPool } from '../db';

/** A copy or a check of a database of many gigabytes on a slow disk. */
const LIMIT_MS = 30 * 60_000;

/** Work that reads every page of the database (L02 §5.3). */
export type WholeFile = <I, O>(definition: ReadDefinition<I, O>, input: I) => Promise<O>;

export function createWholeFile(
  db: Pick<Db, 'conn'>,
  readers: Pick<ReaderPool, 'read'> | undefined,
  /** The storage stops. The job is taken again at the next start. */
  stopped?: AbortSignal,
): WholeFile {
  return async (definition, input) =>
    readers
      ? readers.read(definition, input, {
          timeoutMs: LIMIT_MS,
          background: true,
          signal: stopped,
        })
      : definition.run({ conn: db.conn, check: () => undefined }, input);
}
