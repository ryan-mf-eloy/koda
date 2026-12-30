import * as z from 'zod';
import type { Db, WriteTx } from '../../db';

/** What this desktop still has to tell a host (`host_sync`, L24b §2.2, §5.24). */

const CloseSchema = z.strictObject({
  /** The session of the host. The mirror may be deleted by then. */
  session: z.string(),
  delete: z.boolean(),
});
const DeletionSchema = z.strictObject({
  /** The mirror. The host may not have named its session yet. */
  session: z.string(),
  messageId: z.string(),
  controlId: z.string(),
});
export type OwedClose = z.infer<typeof CloseSchema>;
export type OwedDeletion = z.infer<typeof DeletionSchema>;

const LISTS = {
  pending_closes: z.array(CloseSchema),
  pending_deletes: z.array(DeletionSchema),
} as const;
type Column = keyof typeof LISTS;

export function createOwed(db: Db) {
  function read<C extends Column>(
    from: Pick<Db, 'conn'>,
    column: C,
    hostId: string,
  ): z.infer<(typeof LISTS)[C]> {
    const text = from.conn
      .prepare(`select ${column} from host_sync where host_id = ?`)
      .pluck()
      .get(hostId) as string | undefined;
    return LISTS[column].parse(JSON.parse(text ?? '[]')) as z.infer<(typeof LISTS)[C]>;
  }
  function write(tx: WriteTx, column: Column, hostId: string, list: unknown[]): void {
    tx.conn
      .prepare(
        `insert into host_sync (host_id, ${column}) values (@hostId, @list)
         on conflict (host_id) do update set ${column} = @list`,
      )
      .run({ hostId, list: JSON.stringify(list) });
  }

  return {
    closes: (hostId: string) => read(db, 'pending_closes', hostId),
    deletions: (hostId: string, from: Pick<Db, 'conn'> = db) =>
      read(from, 'pending_deletes', hostId),

    close(tx: WriteTx, hostId: string, close: OwedClose): void {
      const list = read(tx, 'pending_closes', hostId);
      const known = list.find(({ session }) => session === close.session);
      if (known) known.delete ||= close.delete;
      else list.push(close);
      write(tx, 'pending_closes', hostId, list);
    },
    closed(tx: WriteTx, hostId: string, done: OwedClose): void {
      const rest = read(tx, 'pending_closes', hostId).filter(
        // It may have grown into a deletion while the answer was on its way.
        (item) => item.session !== done.session || item.delete !== done.delete,
      );
      write(tx, 'pending_closes', hostId, rest);
    },

    deletion(tx: WriteTx, hostId: string, deletion: OwedDeletion): void {
      const list = read(tx, 'pending_deletes', hostId);
      if (list.some(({ messageId }) => messageId === deletion.messageId)) return;
      write(tx, 'pending_deletes', hostId, [...list, deletion]);
    },
    deleted(tx: WriteTx, hostId: string, of: (deletion: OwedDeletion) => boolean): void {
      const list = read(tx, 'pending_deletes', hostId);
      const rest = list.filter((item) => !of(item));
      if (rest.length < list.length) write(tx, 'pending_deletes', hostId, rest);
    },
  };
}
export type Owed = ReturnType<typeof createOwed>;
