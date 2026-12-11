import type * as z from 'zod';
import {
  MascotSpecSchema,
  validateForm,
  type AgentValidationContext,
  type CreationForm,
  type StepErrors,
} from '@koda/contracts/entities/agent';
import { isId } from '@koda/contracts/ids';
import type { CreateInputSchema, ValidateInputSchema } from '@koda/contracts/rpc/agents';
import { KodaError } from '../kernel';
import {
  assertRoomForAgents,
  ensureOutputDir,
  otherAgentDirs,
  takenNames,
  type AgentsContext,
} from './context';
import { draftOwner } from './drafts';
import { defaultOutputDir } from './folders';
import { defaultPermissions, insertAgent, type NewAgent } from './insert';
import type { CallContext } from './ports';
import { insertTemplate, valuesFromForm } from './templates';
import { agentOf } from './view';

/** `agents.validate` and `agents.create` (L10 §5.1, §5.2). */

export function validationContext(ctx: AgentsContext, ignoreId?: string): AgentValidationContext {
  const out: AgentValidationContext = { takenNames: takenNames(ctx, ignoreId) };
  if (ctx.catalog.isModelAvailable) out.isModelAvailable = ctx.catalog.isModelAvailable;
  if (ctx.grants.isKnownIntegration) out.isKnownIntegration = ctx.grants.isKnownIntegration;
  return out;
}

export function validate(ctx: AgentsContext, input: z.output<typeof ValidateInputSchema>) {
  return { errors: validateForm(input.step, input.form, validationContext(ctx, input.ignoreId)) };
}

/**
 * §5.1 for a create: `agent.name_taken` when the name is the only problem, else `agent.invalid`
 * with the `StepErrors` as params. A provider that is not a connection id is `modelUnavailable`.
 */
export function assertCreatable(ctx: AgentsContext, form: CreationForm): void {
  const errors: StepErrors = validateForm('all', form, validationContext(ctx));
  if (!errors.modelId && !isId('prv', form.providerId)) errors.modelId = 'modelUnavailable';
  const fields = Object.keys(errors);
  if (fields.length === 0) return;
  if (fields.length === 1 && errors.name === 'nameTaken') throw new KodaError('agent.name_taken');
  throw new KodaError('agent.invalid', { params: errors });
}

/**
 * §5.2 permissions: a desktop form may set them; any other principal gets the defaults (widening
 * is local-only, §3.2).
 */
function permissionsFor(
  ctx: AgentsContext,
  form: CreationForm,
  local: boolean,
): NewAgent['permissions'] {
  if (!local || !form.permissions) return defaultPermissions(ctx);
  const p = form.permissions;
  return {
    mode: p.mode,
    send: p.canSendMessages,
    spend: p.canSpendMoney,
    delete: p.canDeleteFiles,
    publish: p.canPublish,
    audience: p.audience,
  };
}

/** Per-boot replay of `agents.create` by idempotency key, until P1's durable store answers it. */
export type CreateReplay = Map<string, string>;

export async function create(
  ctx: AgentsContext,
  replay: CreateReplay,
  input: z.output<typeof CreateInputSchema>,
  call: CallContext,
) {
  const replayKey = input.idempotencyKey ? `${call.principal}\u0000${input.idempotencyKey}` : null;
  const earlier = replayKey ? replay.get(replayKey) : undefined;
  if (earlier) {
    const row = ctx.store.get(earlier);
    if (row) return { value: agentOf(row, ctx.views), changeSeq: ctx.feed.head() };
  }
  const { form } = input;
  assertCreatable(ctx, form);
  assertRoomForAgents(ctx);
  const local = call.principal === 'local-desktop';
  const outputDir = await defaultOutputDir(ctx.folders, form.name, otherAgentDirs(ctx));
  const template = input.saveAsTemplate ? valuesFromForm(form) : null;

  const result = ctx.db.write((tx) => {
    const id = insertAgent(
      ctx,
      tx,
      {
        name: form.name,
        role: form.role,
        description: form.description,
        mascot: MascotSpecSchema.parse(form.mascot),
        providerId: form.providerId,
        modelId: form.modelId,
        effort: form.effort,
        instructions: form.instructions.trim(),
        author: form.templateId ? 'template' : 'user',
        outputDir,
        origin: form.templateId ? 'template' : 'created',
        originRef: form.templateId,
        permissions: permissionsFor(ctx, form, local),
      },
      call.principal,
    );
    // A remote create stores every grant `off` (§5.2).
    const tools = local ? form.tools : form.tools.map((g) => ({ ...g, access: 'off' as const }));
    ctx.grants.set(tx, id, tools);
    ctx.skills.createMany(tx, id, form.skills);
    ctx.skills.setDisabled(tx, id, form.disabledSkills);
    // §5.2 "Knowledge items at M1": the form's `knowledge` list is ignored until L13 (M4).
    if (template && input.saveAsTemplate)
      insertTemplate(ctx, tx, input.saveAsTemplate.name, template);
    if (input.draftId) {
      ctx.db.conn
        .prepare('delete from agent_drafts where id = ? and client_id = ?')
        .run(input.draftId, draftOwner(call));
    }
    return { id, changeSeq: ctx.feed.head() };
  });
  ensureOutputDir(ctx, outputDir);
  if (replayKey) replay.set(replayKey, result.id);
  const row = ctx.store.get(result.id);
  if (!row) throw new KodaError('agent.not_found');
  return { value: agentOf(row, ctx.views), changeSeq: result.changeSeq };
}
