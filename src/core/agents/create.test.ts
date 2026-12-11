import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CREATION_STEPS,
  validateForm,
  type CreationForm,
  type CreationStep,
} from '@koda/contracts/entities/agent';
import { KodaError } from '../kernel';
import {
  DEVICE,
  LOCAL,
  PROVIDER,
  agentsHarness,
  memoryGrants,
  validForm,
  type AgentsHarness,
} from './testing';

let h: AgentsHarness;
afterEach(() => h.close());

async function codeOf(call: Promise<unknown> | (() => unknown)): Promise<string> {
  try {
    await (typeof call === 'function' ? call() : call);
    return 'ok';
  } catch (error) {
    return error instanceof KodaError ? error.code : String(error);
  }
}

const count = (h: AgentsHarness) =>
  h.db.conn.prepare('select count(*) from agents').pluck().get() as number;

describe('agents.create (L10 §5.2)', () => {
  it('L10 AC 1: a second agent whose name differs only by case or accents is agent.name_taken', async () => {
    h = agentsHarness();
    await h.service.create({ form: validForm({ name: 'Zoë' }) }, LOCAL);
    expect(await codeOf(h.service.create({ form: validForm({ name: 'zoe' }) }, LOCAL))).toBe(
      'agent.name_taken',
    );
    expect(await codeOf(h.service.create({ form: validForm({ name: ' ZOË ' }) }, LOCAL))).toBe(
      'agent.name_taken',
    );
    expect(count(h)).toBe(1);
  });

  it('L10 AC 3: a create replayed with the same idempotencyKey returns the same agent and inserts one row', async () => {
    h = agentsHarness();
    const key = '01JF0000000000000000000001';
    const first = await h.service.create({ form: validForm(), idempotencyKey: key }, LOCAL);
    const again = await h.service.create({ form: validForm(), idempotencyKey: key }, LOCAL);
    expect(again.value.id).toBe(first.value.id);
    expect(count(h)).toBe(1);
  });

  it('stores the agent with version 1, the §5.2 defaults, a 0700 output folder and an event', async () => {
    h = agentsHarness();
    const { value, changeSeq } = await h.service.create({ form: validForm() }, LOCAL);
    expect(value).toMatchObject({
      name: 'Rune',
      state: 'active',
      rev: 1,
      mood: 'idle',
      modelStatus: 'unknown',
      instructionsVersion: 1,
      instructions: 'You write small, well-tested changes.',
      permissions: { mode: 'ask', canSendMessages: false, audience: 'only-me' },
      limits: { taskLimit: 2, maxSteps: 60, maxRunMinutes: 30 },
      storage: { limitBytes: 5_368_709_120, usedBytes: null, status: null },
    });
    const dir = join(h.home, 'Koda', 'agents', 'rune');
    expect(value.storage.outputDir).toBe(dir);
    expect(existsSync(dir)).toBe(true);
    if (process.platform !== 'win32') expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(changeSeq).toBe(h.feed.head());
    const names = h.db.conn.prepare('select name from events order by seq').pluck().all();
    expect(names).toContain('agent.created');
    const mac = h.db.conn.prepare('select perm_mac from agents').pluck().get();
    expect(mac).toBe('unsigned');
  });

  it('refuses an invalid form with agent.invalid carrying the step errors', async () => {
    h = agentsHarness();
    let error: unknown;
    try {
      await h.service.create({ form: validForm({ role: '', instructions: 'short' }) }, LOCAL);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(KodaError);
    expect((error as KodaError).messageRef).toEqual({
      key: 'agent.invalid',
      params: { role: 'roleRequired', instructions: 'instructionsShort' },
    });
    expect(
      await codeOf(h.service.create({ form: validForm({ providerId: 'openai' }) }, LOCAL)),
    ).toBe('agent.invalid');
  });

  it('ignores the knowledge list at M1 and removes the draft (§5.2)', async () => {
    h = agentsHarness();
    const form = validForm({
      knowledge: [{ kind: 'link', name: 'Docs', location: 'https://x.y' }],
    });
    const draft = await h.service.saveDraft({ step: 'review', form }, LOCAL);
    await h.service.create({ form, draftId: draft.value.id }, LOCAL);
    expect(await h.service.draft(LOCAL)).toBeNull();
  });

  it('L10 AC 23 (create part): a device create stores the default permissions and every grant off', async () => {
    const grants = memoryGrants();
    h = agentsHarness({ grants });
    const form = validForm({
      permissions: {
        mode: 'full-access',
        canSendMessages: true,
        canSpendMoney: true,
        canDeleteFiles: true,
        canPublish: true,
        audience: 'anyone',
      },
      tools: [{ integrationId: 'github', access: 'write', requiresApproval: false }],
    });
    const { value } = await h.service.create({ form }, DEVICE);
    expect(value.permissions).toMatchObject({
      mode: 'ask',
      canSendMessages: false,
      canSpendMoney: false,
      canDeleteFiles: false,
      canPublish: false,
      audience: 'only-me',
    });
    expect(value.tools).toEqual([
      { integrationId: 'github', access: 'off', requiresApproval: false },
    ]);
    const local = await h.service.create({ form: { ...form, name: 'Ada' } }, LOCAL);
    expect(local.value.permissions.mode).toBe('full-access');
    expect(local.value.tools[0]?.access).toBe('write');
  });

  it('takes the mode default from the permissionMode setting', async () => {
    h = agentsHarness();
    h.settings.set('permissionMode', 'plan', 'local-desktop');
    const { value } = await h.service.create({ form: validForm() }, LOCAL);
    expect(value.permissions.mode).toBe('plan');
  });

  it('saves the form as a template when asked, suffixing a taken name', async () => {
    h = agentsHarness();
    await h.service.create({ form: validForm(), saveAsTemplate: { name: 'Coder' } }, LOCAL);
    await h.service.create(
      { form: validForm({ name: 'Ada' }), saveAsTemplate: { name: 'coder' } },
      LOCAL,
    );
    expect((await h.service.templates()).map((t) => t.name)).toEqual(['coder 2', 'Coder']);
  });

  it('refuses the 201st non-archived agent with agent.limit_reached', async () => {
    h = agentsHarness();
    const insert = h.db.conn.prepare(
      `insert into agents (id, name, name_key, role, mascot_seed, mascot_shape, mascot_hue,
         output_dir, sort_key, created_at, updated_at)
       values (?, ?, ?, 'r', 's', 'circle', 'moss', ?, ?, 0, 0)`,
    );
    for (let i = 0; i < 200; i += 1) {
      const id = `agt_01JF${String(i).padStart(22, '0')}`;
      insert.run(id, `a${i}`, `a${i}`, `/x/${i}`, i);
    }
    expect(await codeOf(h.service.create({ form: validForm() }, LOCAL))).toBe(
      'agent.limit_reached',
    );
  });
});

describe('agents.validate (L10 §5.1)', () => {
  /** 40 forms: each step against 8 variations of the form. */
  function fixtures(): { step: CreationStep | 'all'; form: CreationForm }[] {
    const forms: CreationForm[] = [
      validForm(),
      validForm({ name: 'taken' }),
      validForm({ name: ' TÁKEN ' }),
      validForm({ name: '', role: '' }),
      validForm({ name: 'x'.repeat(40), role: 'y'.repeat(41), description: 'z'.repeat(281) }),
      validForm({ providerId: '', modelId: '', instructions: 'too short' }),
      validForm({ mascot: { seed: 'BAD SEED', shape: 'blob', hue: 'moss', accessory: 'none' } }),
      validForm({
        instructions: 'i'.repeat(50_001),
        tools: [
          { integrationId: 'github', access: 'read', requiresApproval: true },
          { integrationId: 'github', access: 'write', requiresApproval: false },
        ],
      }),
    ];
    const steps: (CreationStep | 'all')[] = [...CREATION_STEPS].filter((s) => s !== 'start');
    steps.push('all');
    return forms.flatMap((form) => steps.map((step) => ({ step, form })));
  }

  it('L10 AC 2: agents.validate returns the errors of the shared validateForm for 40 forms', async () => {
    h = agentsHarness();
    await h.service.create({ form: validForm({ name: 'Taken' }) }, LOCAL);
    const cases = fixtures();
    expect(cases).toHaveLength(40);
    for (const { step, form } of cases) {
      const expected = validateForm(step, form, { takenNames: ['Taken'] });
      expect(await h.service.validate({ step, form }), `${step} ${form.name}`).toEqual({
        errors: expected,
      });
    }
  });

  it('leaves ignoreId out of the uniqueness check', async () => {
    h = agentsHarness();
    const { value } = await h.service.create({ form: validForm() }, LOCAL);
    expect((await h.service.validate({ step: 'identity', form: validForm() })).errors).toEqual({
      name: 'nameTaken',
    });
    expect(
      (await h.service.validate({ step: 'identity', form: validForm(), ignoreId: value.id }))
        .errors,
    ).toEqual({});
  });

  it('checks model availability when the catalogue can (L04)', async () => {
    h = agentsHarness({
      catalog: {
        status: () => 'ok',
        defaultChat: () => null,
        isModelAvailable: (model) => model === 'model-a',
      },
    });
    expect(
      await h.service.validate({ step: 'brain', form: validForm({ modelId: 'gone' }) }),
    ).toEqual({
      errors: { modelId: 'modelUnavailable' },
    });
    expect(PROVIDER).toMatch(/^prv_/);
  });
});
