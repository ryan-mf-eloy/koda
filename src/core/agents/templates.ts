import * as z from 'zod';
import {
  AGENT_LIMITS,
  AgentTemplateSchema,
  AgentToolGrantsSchema,
  MascotSpecSchema,
  agentNameKey,
  type AgentTemplate,
  type CreationForm,
  type MascotSpec,
} from '@koda/contracts/entities/agent';
import { isId } from '@koda/contracts/ids';
import type { WriteTx } from '../db';
import { KodaError, toIso } from '../kernel';
import { requireAgent, type AgentsContext } from './context';
import { uniqueName } from './names';
import type { ToolGrant } from './ports';
import { mascotOf } from './view';

/** Templates (L10 §2 `agent_templates`, §5.8): save, rename, soft delete, restore within 24 h. */

const RESTORE_WINDOW_MS = 24 * 60 * 60 * 1000;

interface TemplateRow {
  id: string;
  name: string;
  role: string;
  description: string;
  mascot_seed: string;
  mascot_shape: string;
  mascot_hue: string;
  mascot_accessory: string;
  provider_id: string | null;
  model_id: string | null;
  effort: string;
  instructions: string;
  tools: string;
  library_skills: string;
  saved_at: number;
  deleted_at: number | null;
}

interface SkillRow {
  name: string;
  title: string;
  description: string;
  instructions: string;
  files: string;
  tools: string;
}

const Names = z.array(z.string().min(1).max(128));
const StoredFiles = z.array(z.object({ path: z.string(), sizeBytes: z.number().int().min(0) }));
const StoredTools = z.array(z.string());

/** What a template is made of, from an agent or from a form. */
export interface TemplateValues {
  role: string;
  description: string;
  mascot: MascotSpec;
  providerId: string | null;
  modelId: string | null;
  effort: string;
  instructions: string;
  tools: readonly ToolGrant[];
  librarySkills: readonly string[];
}

function liveNames(ctx: AgentsContext, exceptId?: string): string[] {
  const rows = ctx.db.conn
    .prepare('select id, name from agent_templates where deleted_at is null')
    .all() as { id: string; name: string }[];
  return rows.filter((r) => r.id !== exceptId).map((r) => r.name);
}

function rowOf(ctx: AgentsContext, id: string): TemplateRow | undefined {
  return ctx.db.conn.prepare('select * from agent_templates where id = ?').get(id) as
    TemplateRow | undefined;
}

export function templateOf(ctx: AgentsContext, row: TemplateRow): AgentTemplate {
  const skills = ctx.db.conn
    .prepare('select * from agent_template_skills where template_id = ? order by name')
    .all(row.id) as SkillRow[];
  const snapshots = skills.map((s) => ({
    name: s.name,
    title: s.title,
    description: s.description,
    instructions: s.instructions,
    files: StoredFiles.parse(JSON.parse(s.files)).map((f) => ({
      name: f.path,
      sizeBytes: f.sizeBytes,
    })),
    tools: StoredTools.parse(JSON.parse(s.tools)),
  }));
  const library = Names.parse(JSON.parse(row.library_skills));
  return AgentTemplateSchema.parse({
    id: row.id,
    name: row.name,
    role: row.role,
    description: row.description,
    mascot: mascotOf(row),
    skills: [...new Set([...library, ...snapshots.map((s) => s.name)])],
    skillSnapshots: snapshots,
    savedAt: toIso(row.saved_at),
    providerId: row.provider_id,
    modelId: row.model_id,
    effort: row.effort,
    instructions: row.instructions,
    tools: AgentToolGrantsSchema.parse(JSON.parse(row.tools)),
  });
}

/** Deletes templates whose soft delete is older than the restore window (§5.8). */
export function purgeTemplates(ctx: AgentsContext): void {
  const cutoff = ctx.clock.now() - RESTORE_WINDOW_MS;
  const stale = ctx.db.conn
    .prepare('select count(*) from agent_templates where deleted_at is not null and deleted_at < ?')
    .pluck()
    .get(cutoff) as number;
  if (stale === 0) return;
  ctx.db.write(() => {
    ctx.db.conn
      .prepare('delete from agent_templates where deleted_at is not null and deleted_at < ?')
      .run(cutoff);
  });
}

export function listTemplates(ctx: AgentsContext): AgentTemplate[] {
  purgeTemplates(ctx);
  const rows = ctx.db.conn
    .prepare(
      'select * from agent_templates where deleted_at is null order by saved_at desc, id desc limit ?',
    )
    .all(AGENT_LIMITS.templatesMax) as TemplateRow[];
  return rows.map((row) => templateOf(ctx, row));
}

/** Inserts a template inside `tx`; a taken name gets ` 2`, ` 3`… (§5.8). Returns its id. */
export function insertTemplate(
  ctx: AgentsContext,
  tx: WriteTx,
  name: string,
  values: TemplateValues,
): string {
  const count = ctx.db.conn
    .prepare('select count(*) from agent_templates where deleted_at is null')
    .pluck()
    .get() as number;
  if (count >= AGENT_LIMITS.templatesMax) throw new KodaError('template.limit_reached');
  const unique = uniqueName(name.trim().normalize('NFC'), liveNames(ctx), {
    max: AGENT_LIMITS.templateNameMax,
  });
  const id = ctx.ids.next('tpl');
  ctx.db.conn
    .prepare(
      `insert into agent_templates (id, name, name_key, role, description, mascot_seed, mascot_shape,
         mascot_hue, mascot_accessory, provider_id, model_id, effort, instructions, tools,
         library_skills, saved_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      unique,
      agentNameKey(unique),
      values.role,
      values.description,
      values.mascot.seed,
      values.mascot.shape,
      values.mascot.hue,
      values.mascot.accessory,
      values.providerId,
      values.modelId,
      values.effort,
      values.instructions,
      JSON.stringify(values.tools),
      JSON.stringify(values.librarySkills),
      ctx.clock.now(),
    );
  ctx.feed.append(tx, [{ topic: 'templates', entityId: id, op: 'upsert' }]);
  return id;
}

/** A form's values as a template (§5.8): fails `agent.invalid` when the form cannot be shown. */
export function valuesFromForm(form: CreationForm): TemplateValues {
  const mascot = MascotSpecSchema.safeParse(form.mascot);
  const role = form.role.trim();
  if (!mascot.success)
    throw new KodaError('agent.invalid', { params: { mascot: 'mascotInvalid' } });
  if (role.length > AGENT_LIMITS.roleMax)
    throw new KodaError('agent.invalid', { params: { role: 'roleLong' } });
  if (form.description.length > AGENT_LIMITS.descriptionMax)
    throw new KodaError('agent.invalid', { params: { description: 'descriptionLong' } });
  const instructions = form.instructions.trim();
  if (instructions.length > AGENT_LIMITS.instructionsMax)
    throw new KodaError('agent.invalid', { params: { instructions: 'instructionsLong' } });
  const chosen = isId('prv', form.providerId) && form.modelId.length > 0;
  return {
    role,
    description: form.description,
    mascot: mascot.data,
    providerId: chosen ? form.providerId : null,
    modelId: chosen ? form.modelId : null,
    effort: form.effort,
    instructions,
    tools: form.tools,
    librarySkills: [],
  };
}

/** A stored agent's values as a template (§5.8). */
export function valuesFromAgent(ctx: AgentsContext, agentId: string): TemplateValues {
  const row = requireAgent(ctx, agentId);
  return {
    role: row.role,
    description: row.description,
    mascot: mascotOf(row),
    providerId: row.provider_id,
    modelId: row.model_id,
    effort: row.effort,
    instructions: ctx.store.version(row.id, row.instructions_version)?.text ?? '',
    tools: ctx.grants.list(row.id),
    librarySkills: ctx.skills.enabledLibrarySkills(row.id),
  };
}

export function saveTemplate(
  ctx: AgentsContext,
  name: string,
  values: TemplateValues,
): { value: AgentTemplate; changeSeq: number } {
  return ctx.db.write((tx) => {
    const id = insertTemplate(ctx, tx, name, values);
    const row = rowOf(ctx, id);
    if (!row) throw new KodaError('core.internal', { detail: 'template vanished' });
    return { value: templateOf(ctx, row), changeSeq: ctx.feed.head() };
  });
}

function liveTemplate(ctx: AgentsContext, id: string): TemplateRow {
  const row = rowOf(ctx, id);
  if (!row || row.deleted_at !== null) throw new KodaError('template.not_found');
  return row;
}

export function renameTemplate(ctx: AgentsContext, id: string, name: string) {
  return ctx.db.write((tx) => {
    liveTemplate(ctx, id);
    const next = name.trim().normalize('NFC');
    const key = agentNameKey(next);
    if (liveNames(ctx, id).some((n) => agentNameKey(n) === key)) {
      throw new KodaError('template.name_taken');
    }
    ctx.db.conn
      .prepare('update agent_templates set name = ?, name_key = ? where id = ?')
      .run(next, key, id);
    const changeSeq = ctx.feed.append(tx, [{ topic: 'templates', entityId: id, op: 'upsert' }]);
    return { value: templateOf(ctx, liveTemplate(ctx, id)), changeSeq };
  });
}

export function deleteTemplate(ctx: AgentsContext, id: string) {
  return ctx.db.write((tx) => {
    liveTemplate(ctx, id);
    ctx.db.conn
      .prepare('update agent_templates set deleted_at = ? where id = ?')
      .run(ctx.clock.now(), id);
    const changeSeq = ctx.feed.append(tx, [{ topic: 'templates', entityId: id, op: 'delete' }]);
    return { value: { ok: true as const }, changeSeq };
  });
}

/** Clears the soft delete within 24 h; a name taken meanwhile gets ` 2`, ` 3`…. */
export function restoreTemplate(ctx: AgentsContext, id: string) {
  purgeTemplates(ctx);
  return ctx.db.write((tx) => {
    const row = rowOf(ctx, id);
    if (!row || row.deleted_at === null) throw new KodaError('template.not_found');
    const name = uniqueName(row.name, liveNames(ctx, id), { max: AGENT_LIMITS.templateNameMax });
    ctx.db.conn
      .prepare('update agent_templates set deleted_at = null, name = ?, name_key = ? where id = ?')
      .run(name, agentNameKey(name), id);
    const changeSeq = ctx.feed.append(tx, [{ topic: 'templates', entityId: id, op: 'upsert' }]);
    return { value: { ok: true as const }, changeSeq };
  });
}
