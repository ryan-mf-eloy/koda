import * as z from 'zod';

/**
 * "Restore backup" from main's failed-start dialog (L01 §4.1, §6). The Core cannot run, so main
 * leaves this file in the data dir and starts the Core again; at boot, before the database opens,
 * the Core stages the newest usable backup through L02's replace marker (§4.4) and deletes the
 * file. Written atomically by main; parsed with this schema by the Core.
 */
export const RESTORE_REQUEST_FILE = 'koda.restore-request.json';

export const RestoreRequestSchema = z.strictObject({
  op: z.literal('restore-latest'),
  requestedAt: z.iso.datetime(),
});
export type RestoreRequest = z.infer<typeof RestoreRequestSchema>;
