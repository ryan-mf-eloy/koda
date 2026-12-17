import * as z from 'zod';
import { elicitationQuestion } from '../../mcp';
import { blocked } from './m6-bridge-access';
import type { Kernel } from './types';

type Ask = (params: object) => Promise<string>;
const label = z.string().min(1).max(200);
const answered = z.object({ answered: z.literal(true), values: z.record(z.string(), z.unknown()) });
const options = z.array(z.object({ label, description: z.string().max(500).optional() })).max(50);
const questions = z.object({
  questions: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        question: label,
        header: label.optional(),
        options: options.nullish(),
        isOther: z.boolean().optional(),
        isSecret: z.literal(false).optional(),
      }),
    )
    .min(1)
    .max(12),
});
const copilot = z.object({
  question: label,
  choices: z.array(label).max(50).optional(),
  allowFreeform: z.boolean().default(true),
});

function field(id: string, question: string, choices: z.output<typeof options>, free: boolean) {
  if (!free && choices.length)
    return {
      id,
      label: question,
      required: true,
      kind: 'select',
      options: choices.map((o) => ({ ...o, value: o.label })),
    };
  const help = choices.map((o) => o.label).join(' / ');
  return { id, label: question, required: true, kind: 'text', ...(help ? { help } : {}) };
}
async function values(ask: Ask, params: object) {
  return answered.parse(JSON.parse(await ask(params))).values;
}
export async function codexInput(input: unknown, ask: Ask) {
  const q = questions.parse(input).questions;
  if (new Set(q.map((x) => x.id)).size !== q.length) throw blocked();
  const fields = q.map((x, i) => field('q' + i, x.question, x.options ?? [], !!x.isOther));
  const result = await values(ask, { title: q[0]?.header ?? q[0]?.question, fields });
  return {
    answers: Object.fromEntries(
      q.map((x, i) => [x.id, { answers: [z.string().parse(result['q' + i])] }]),
    ),
  };
}
export async function copilotInput(input: unknown, ask: Ask) {
  const q = copilot.parse(input);
  const choices = q.choices ?? [];
  if (!q.allowFreeform && !choices.length) throw blocked();
  const fields = [
    field(
      'answer',
      q.question,
      choices.map((label) => ({ label })),
      q.allowFreeform,
    ),
  ];
  const result = await values(ask, { title: q.question, fields });
  const answer = z.string().parse(result.answer);
  return { answer, wasFreeform: !choices.includes(answer) };
}
export async function acpInput(k: Kernel, input: unknown, ask: Ask) {
  try {
    const { message } = z
      .object({ message: z.string().min(1).max(500), mode: z.literal('form') })
      .parse(input);
    const form = elicitationQuestion(k.ids.next('eli'), k.clock.now(), input);
    if (form.block.type !== 'form' || !form.validate) return { action: 'decline' };
    const fields = form.block.fields.map(({ id, kind, label, required, options }) => ({
      id,
      kind,
      label,
      required,
      options,
    }));
    const result = await values(ask, { title: message, fields });
    return { action: 'accept', content: form.validate(result) };
  } catch {
    return { action: 'decline' };
  }
}
