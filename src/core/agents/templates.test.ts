import { afterEach, describe, expect, it } from 'vitest';
import { KodaError } from '../kernel';
import { LOCAL, PROVIDER, agentsHarness, validForm, type AgentsHarness } from './testing';

let h: AgentsHarness;
afterEach(() => h.close());

const DAY = 24 * 60 * 60 * 1000;

async function codeOf(call: () => unknown): Promise<string> {
  try {
    await call();
    return 'ok';
  } catch (error) {
    return error instanceof KodaError ? error.code : String(error);
  }
}

describe('templates (L10 §5.8)', () => {
  it('saves from an agent and from a form, newest first', async () => {
    h = agentsHarness();
    const agent = (await h.service.create({ form: validForm() }, LOCAL)).value;
    const fromAgent = await h.service.saveTemplate(
      { source: { agentId: agent.id }, name: 'Coder' },
      LOCAL,
    );
    expect(fromAgent.value).toMatchObject({
      name: 'Coder',
      role: 'Engineer',
      providerId: PROVIDER,
      modelId: 'model-a',
      instructions: agent.instructions,
      tools: [],
      skills: [],
      skillSnapshots: [],
    });
    h.clock.advance(1);
    await h.service.saveTemplate(
      { source: { form: validForm({ providerId: '', modelId: '' }) }, name: 'Blank' },
      LOCAL,
    );
    const list = await h.service.templates();
    expect(list.map((t) => t.name)).toEqual(['Blank', 'Coder']);
    expect(list[0]).toMatchObject({ providerId: null, modelId: null });
  });

  it('renames with uniqueness; unknown ids are template.not_found', async () => {
    h = agentsHarness();
    const a = (await h.service.saveTemplate({ source: { form: validForm() }, name: 'One' }, LOCAL))
      .value;
    await h.service.saveTemplate({ source: { form: validForm() }, name: 'Two' }, LOCAL);
    expect((await h.service.renameTemplate({ id: a.id, name: 'Uno' }, LOCAL)).value.name).toBe(
      'Uno',
    );
    return Promise.all([
      codeOf(() => h.service.renameTemplate({ id: a.id, name: 'two' }, LOCAL)),
      codeOf(() => h.service.deleteTemplate({ id: 'tpl_01JF0000000000000000000000' }, LOCAL)),
    ]).then(([taken, missing]) => {
      expect(taken).toBe('template.name_taken');
      expect(missing).toBe('template.not_found');
    });
  });

  it('L10 AC 22: a deleted template can be restored within 24 h and is purged after', async () => {
    h = agentsHarness();
    const kept = await h.service.saveTemplate(
      { source: { form: validForm() }, name: 'Kept' },
      LOCAL,
    );
    const gone = await h.service.saveTemplate(
      { source: { form: validForm() }, name: 'Gone' },
      LOCAL,
    );
    await h.service.deleteTemplate({ id: kept.value.id }, LOCAL);
    await h.service.deleteTemplate({ id: gone.value.id }, LOCAL);
    expect(await h.service.templates()).toEqual([]);

    h.clock.advance(DAY - 1);
    await h.service.restoreTemplate({ id: kept.value.id }, LOCAL);
    expect((await h.service.templates()).map((t) => t.name)).toEqual(['Kept']);

    h.clock.advance(2);
    expect(await codeOf(() => h.service.restoreTemplate({ id: gone.value.id }, LOCAL))).toBe(
      'template.not_found',
    );
    const rows = h.db.conn.prepare('select id from agent_templates').pluck().all();
    expect(rows).toEqual([kept.value.id]);
  });

  it('refuses the 201st template with template.limit_reached', async () => {
    h = agentsHarness();
    for (let i = 0; i < 200; i += 1) {
      await h.service.saveTemplate({ source: { form: validForm() }, name: `T${i}` }, LOCAL);
    }
    expect(
      await codeOf(() =>
        h.service.saveTemplate({ source: { form: validForm() }, name: 'One more' }, LOCAL),
      ),
    ).toBe('template.limit_reached');
  });

  it('refuses to restore a deleted template while 200 others exist', async () => {
    h = agentsHarness();
    const first = await h.service.saveTemplate(
      { source: { form: validForm() }, name: 'Gone' },
      LOCAL,
    );
    await h.service.deleteTemplate({ id: first.value.id }, LOCAL);
    for (let i = 0; i < 200; i += 1) {
      await h.service.saveTemplate({ source: { form: validForm() }, name: `T${i}` }, LOCAL);
    }
    expect(await codeOf(() => h.service.restoreTemplate({ id: first.value.id }, LOCAL))).toBe(
      'template.limit_reached',
    );
  });
});
