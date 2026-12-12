import * as z from 'zod';
import { KodaError } from '../../kernel';

/**
 * Inputs of `ask_user` and `request_decision` (L08 §5.10 UI group) and the check of a
 * `toolInputs.answer` against the request it answers (L08 §3.2: `tool.input_invalid`).
 */

const Id = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
const Text = (max: number) => z.string().min(1).max(max);

/** Field kinds an agent may ask for; `secret` goes through `request_secret` only. */
export const ASK_FIELD_KINDS = [
  'text',
  'textarea',
  'select',
  'radio',
  'checkbox',
  'number',
  'date',
  'toggle',
] as const;

const Option = z.strictObject({
  value: Text(200),
  label: Text(200),
  description: z.string().max(500).optional(),
});

export const AskFieldSchema = z
  .strictObject({
    id: Id,
    kind: z.enum(ASK_FIELD_KINDS),
    label: Text(200),
    placeholder: z.string().max(500).optional(),
    help: z.string().max(500).optional(),
    required: z.boolean().optional(),
    options: z.array(Option).min(1).max(50).optional(),
    default_value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
  })
  .refine((f) => (f.kind !== 'select' && f.kind !== 'radio') || f.options !== undefined, {
    message: 'select and radio fields need options',
    path: ['options'],
  });

const unique =
  <T>(key: (item: T) => string) =>
  (items: readonly T[]) =>
    new Set(items.map(key)).size === items.length;

export const AskUserInputSchema = z.strictObject({
  title: Text(500),
  description: z.string().max(500).optional(),
  fields: z
    .array(AskFieldSchema)
    .min(1)
    .max(12)
    .refine(
      unique((f: { id: string }) => f.id),
      'duplicate field id',
    ),
  submit_label: z.string().min(1).max(200).optional(),
});

export const DecisionOptionSchema = z.strictObject({
  id: Id,
  label: Text(200),
  description: z.string().max(500).optional(),
  tone: z.enum(['neutral', 'success', 'warning', 'danger', 'info']).optional(),
  recommended: z.boolean().optional(),
});

export const RequestDecisionInputSchema = z.strictObject({
  title: Text(500),
  description: z.string().max(500).optional(),
  details: z
    .array(z.strictObject({ label: Text(200), value: z.string().max(2_000) }))
    .max(8)
    .optional(),
  options: z
    .array(DecisionOptionSchema)
    .min(2)
    .max(6)
    .refine(
      unique((o: { id: string }) => o.id),
      'duplicate option id',
    ),
});

export type AskField = z.infer<typeof AskFieldSchema>;
export type AskUserInput = z.infer<typeof AskUserInputSchema>;
export type RequestDecisionInput = z.infer<typeof RequestDecisionInputSchema>;

/** L08 §5.10: a field whose id or label suggests a credential (`tool.use_request_secret`). */
const CREDENTIAL = /password|token|secret|api ?key/i;

export function looksLikeCredential(field: Pick<AskField, 'id' | 'label'>): boolean {
  const plain = (text: string) => text.replace(/[_-]+/g, ' ');
  return CREDENTIAL.test(plain(field.id)) || CREDENTIAL.test(plain(field.label));
}

export type AnswerValue = string | number | boolean | string[];

function invalid(detail: string): KodaError {
  return new KodaError('tool.input_invalid', { detail });
}

function checkValue(field: AskField, value: AnswerValue): void {
  const allowed = new Set((field.options ?? []).map((o) => o.value));
  switch (field.kind) {
    case 'text':
    case 'textarea':
      if (typeof value !== 'string') throw invalid(`values.${field.id}: text`);
      return;
    case 'date':
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value))
        throw invalid(`values.${field.id}: date`);
      return;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value))
        throw invalid(`values.${field.id}: number`);
      return;
    case 'toggle':
      if (typeof value !== 'boolean') throw invalid(`values.${field.id}: boolean`);
      return;
    case 'select':
    case 'radio':
      if (typeof value !== 'string' || !allowed.has(value))
        throw invalid(`values.${field.id}: option`);
      return;
    case 'checkbox':
      if (field.options === undefined) {
        if (typeof value !== 'boolean') throw invalid(`values.${field.id}: boolean`);
        return;
      }
      if (!Array.isArray(value) || value.some((v) => !allowed.has(v)))
        throw invalid(`values.${field.id}: options`);
      return;
  }
}

/** The values of a form answer, checked against the fields the agent asked for. */
export function checkFormValues(
  fields: readonly AskField[],
  values: Readonly<Record<string, AnswerValue>>,
): Record<string, AnswerValue> {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const out: Record<string, AnswerValue> = {};
  for (const [id, value] of Object.entries(values)) {
    const field = byId.get(id);
    if (!field) throw invalid(`values.${id}: unknown field`);
    checkValue(field, value);
    out[id] = value;
  }
  for (const field of fields) {
    const value = out[field.id];
    const empty = value === undefined || value === '' || (Array.isArray(value) && !value.length);
    if (field.required === true && empty) throw invalid(`values.${field.id}: required`);
  }
  return out;
}
