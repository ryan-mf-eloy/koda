import * as z from 'zod';

export const MessageRefSchema = z.object({
  key: z.string().min(1).max(200),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

/** `KodaErrorData` (errors.ts) as a schema, for validating errors received from another process. */
export const KodaErrorSchema = z.object({
  code: z.string().regex(/^[a-z_]+(\.[a-z_]+)+$/),
  retryable: z.boolean(),
  message: MessageRefSchema,
  detail: z.string().optional(),
  cause: z.object({ code: z.string() }).optional(),
});
