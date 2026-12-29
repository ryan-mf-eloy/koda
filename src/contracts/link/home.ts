import { oc } from '@orpc/contract';
import * as z from 'zod';
import { McpServerIdSchema } from '../entities/mcp';
import {
  BlobIdSchema,
  CallIdSchema,
  ChunkSchema,
  CodeSchema,
  Count,
  CredentialRefSchema,
  LINK_LIMITS,
  Label,
  Ms,
  OwnedJson,
  RunRef,
  SessionRef,
  Text,
} from './shared';

/**
 * `home.*` (L24b §3.2, §5.19, §5.20): what the Core of a host asks of the desktop, and nothing
 * else. The desktop checks the run and the target against the grants it sent, and decides with its
 * own rules. `input` and a result belong to the module of the tool, which parses them.
 */
const caller = { rootRunId: RunRef, runId: RunRef };
/** A write that waited on the host says so and says how the run was when it was made (R77). */
const replay = z
  .strictObject({
    recordedAt: Ms,
    taint: z.enum(['clean', 'exposed', 'tainted']),
    instructionSource: z.enum(['owner', 'agent', 'external']),
    mode: Label,
    chainDepth: Count,
  })
  .optional();
const write = { ...caller, callId: CallIdSchema, replay, input: OwnedJson };
const tool = Label;
const query = { ...caller, query: Text(8_192), limit: z.int().min(1).max(100) };
const Result = z.strictObject({ result: OwnedJson });

export const homeContract = {
  memory: {
    search: oc.input(z.strictObject(query)).output(Result),
    write: oc.input(z.strictObject({ ...write, op: Label })).output(Result),
  },
  knowledge: {
    search: oc
      .input(z.strictObject({ ...query, itemIds: z.array(Label).max(1_000).optional() }))
      .output(Result),
  },
  tasks: { call: oc.input(z.strictObject({ ...write, tool })).output(Result) },
  blobs: {
    /** Only what the root run was given. */
    read: oc
      .input(
        z.strictObject({
          ...caller,
          id: BlobIdSchema,
          offset: Count,
          length: z.int().min(1).max(LINK_LIMITS.chunkBytes),
        }),
      )
      .output(z.strictObject({ chunk: ChunkSchema, final: z.boolean() })),
  },
  skills: {
    write: oc.input(z.strictObject({ ...write, op: z.enum(['create', 'revise']) })).output(Result),
  },
  routines: { call: oc.input(z.strictObject({ ...write, tool })).output(Result) },
  workers: {
    start: oc.input(z.strictObject({ ...write, tool })).output(
      z.union([
        z.strictObject({
          workerRunId: RunRef,
          where: z.literal('host'),
          hostSessionId: SessionRef,
        }),
        z.strictObject({ workerRunId: RunRef, where: z.literal('desktop') }),
        Result,
      ]),
    ),
  },
  mcp: {
    call: oc
      .input(
        z.strictObject({
          ...caller,
          callId: CallIdSchema,
          serverId: McpServerIdSchema,
          tool,
          input: OwnedJson,
          /** What the host decided. Shown to the person, never used to decide (R79). */
          hostDecision: z.strictObject({
            verdict: z.enum(['allow', 'ask']),
            taint: z.array(z.strictObject({ kind: Label, ref: Label.optional() })).max(64),
          }),
        }),
      )
      .output(Result),
  },
  vault: {
    /** The values travel by `hostlink.runs.credentials`, before this answer. */
    requestFill: oc
      .input(
        z.strictObject({
          ...caller,
          callId: CallIdSchema,
          secretRef: CredentialRefSchema,
          origin: Text(2_048),
          frameOrigin: Text(2_048),
          fields: z
            .array(z.enum(['username', 'password', 'totp']))
            .min(1)
            .max(3),
        }),
      )
      .output(
        z.discriminatedUnion('status', [
          z.strictObject({ status: z.literal('filled_sent') }),
          z.strictObject({ status: z.literal('denied'), code: CodeSchema }),
        ]),
      ),
  },
};
