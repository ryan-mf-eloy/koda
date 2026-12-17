import * as z from 'zod';
import { idSchema } from '../schemas/ids';
import { CodeLabelSchema, CodePathSchema } from './code';
export const TerminalSizeShape = { cols: z.int().min(2).max(1000), rows: z.int().min(1).max(500) };
export const TerminalSizeSchema = z.strictObject(TerminalSizeShape);
export const TerminalStateSchema = z.enum(['starting', 'running', 'lost', 'reattaching', 'exited']);
export const TerminalViewSchema = z.strictObject({
  id: idSchema('trm'),
  repoId: idSchema('rep').optional(),
  worktreeId: idSchema('wtr').optional(),
  hostId: idSchema('hst').optional(),
  title: CodeLabelSchema,
  cwd: CodePathSchema,
  shell: CodePathSchema,
  kind: z.enum(['user', 'setup', 'archive', 'signin']),
  state: TerminalStateSchema,
  exitCode: z.int().nullable(),
  generation: z.int().nonnegative().optional(),
  ...TerminalSizeShape,
  remoteInput: z
    .array(
      z.strictObject({
        deviceId: idSchema('dev'),
        deviceName: CodeLabelSchema,
        until: z.iso.datetime(),
      }),
    )
    .max(100)
    .optional(),
});
export const TerminalChunkSchema = z
  .string()
  .max(65536)
  .refine((data) => new TextEncoder().encode(data).byteLength <= 65536);
export const TerminalSnapshotSchema = z.strictObject({
  kind: z.literal('snapshot'),
  seq: z.int().nonnegative(),
  data: z.string().max(16 * 1024 * 1024),
});
export const TerminalEventSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('output'),
    seq: z.int().nonnegative(),
    data: TerminalChunkSchema,
  }),
  z.strictObject({ kind: z.literal('exit'), code: z.int().nullable() }),
]);
export type TerminalSize = z.infer<typeof TerminalSizeSchema>;
export type TerminalView = z.infer<typeof TerminalViewSchema>;
export type TerminalSnapshot = z.infer<typeof TerminalSnapshotSchema>;
export type TerminalEvent = z.infer<typeof TerminalEventSchema>;
