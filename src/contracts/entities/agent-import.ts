import * as z from 'zod';
import { idSchema } from '../schemas/ids';
import { KeyTextSchema } from '../text';
import { AgentSchema, AgentStorageSummarySchema, FormKnowledgeItemSchema } from './agent';
import { MemoryTextSchema } from './memory';
import { ReviewSkillSchema } from './skills';
const bytes = z.int().nonnegative();
export const AgentStorageSchema = AgentStorageSummarySchema.extend({
  breakdown: z.strictObject({ artifacts: bytes, memory: bytes, knowledge: bytes, cache: bytes }),
  lastCleanedAt: z.iso.datetime().optional(),
  recountedAt: z.iso.datetime().nullable(),
});
export const ImportReviewSchema = AgentSchema.pick({
  name: true,
  role: true,
  description: true,
  mascot: true,
  modelId: true,
  tools: true,
  permissions: true,
  instructions: true,
  fallbackAllowCrossing: true,
})
  .extend({
    importId: idSchema('imp'),
    jobId: idSchema('job').optional(),
    expiresAt: z.iso.datetime(),
    modelUnavailable: z.boolean(),
    skills: z.array(ReviewSkillSchema).max(100),
    routines: z.array(z.strictObject({ name: z.string(), instruction: z.string() })),
    knowledge: z.array(FormKnowledgeItemSchema).max(200),
    memory: z.array(MemoryTextSchema.extend({ pinned: z.boolean() })),
    conversationCount: z.int().nonnegative(),
    warnings: z.array(KeyTextSchema),
  })
  .strict();
export type ImportReview = z.infer<typeof ImportReviewSchema>;
export type AgentStorage = z.infer<typeof AgentStorageSchema>;
