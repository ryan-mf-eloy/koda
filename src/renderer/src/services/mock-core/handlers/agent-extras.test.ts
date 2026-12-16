import { describe, expect, it } from 'vitest';
import type { CreationForm } from '@koda/contracts/entities/agent';
import { KodaError } from '@koda/contracts/errors';
import { createMockCore, fixtureId } from '..';

import { fileUpload, installCrypto } from '../context/test-files';
installCrypto();
const PROVIDER = fixtureId('prv', 'anthropic');
const core = (seed = 'default') =>
  createMockCore({ params: new URLSearchParams(`live=off&seed=${seed}`) });

async function code(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof KodaError)) throw new Error('expected a KodaError');
  return error.code;
}

function form(name: string): CreationForm {
  return {
    templateId: null,
    name,
    role: 'Reviewer',
    description: '',
    mascot: { seed: 'iris', shape: 'cloud', hue: 'iris', accessory: 'none' },
    providerId: PROVIDER,
    modelId: 'claude-sonnet-5-5',
    effort: 'medium',
    instructions: '# Role\nYou review pull requests.',
    tools: [],
    skills: [],
    disabledSkills: [],
    knowledge: [],
  };
}

it('L10 creates knowledge items and own skills with the agent and consumes the uploaded file once', async () => {
  const mock = core();
  const client = mock.client;
  const file = await fileUpload(mock, 'note.md', 'Real text');
  const creation = form('Iris');
  creation.knowledge = [
    {
      name: file.name,
      kind: 'file',
      location: file.name,
      sizeBytes: file.sizeBytes,
      uploadId: file.uploadId,
    },
    { kind: 'link', name: 'Example', location: 'https://example.test/guide' },
  ];
  creation.skills = [
    {
      name: 'style',
      title: 'Style',
      description: 'Check project style.',
      instructions: 'Read all docs.',
      files: [],
      tools: [],
    },
  ];
  const {
    value: { id: agentId },
  } = await client.agents.create({ form: creation });
  const files = await client.knowledge.list({ agentId });
  expect(files).toHaveLength(2);
  const itemId = files.find((row) => row.name === file.name)!.id;
  expect((await client.knowledge.chunk({ itemId, chunk: 1 })).text).toContain('Real text');
  expect((await client.skills.list({ scope: 'agent', agentId })).items[0]?.name).toBe('style');
  await expect(
    client.agents.create({ form: { ...creation, name: 'Second' } }),
  ).rejects.toHaveProperty('code');
  expect((await client.agents.list({})).items.map((row) => row.name)).not.toContain('Second');
  mock.dispose();
});
describe('mock agents.* creation, templates and history (L10 §5.1–§5.3, §5.8)', () => {
  it('serves the fixture templates newest first under tpl_ ids', async () => {
    const templates = await core().client.agents.templates({});
    expect(templates.map((row) => row.name)).toEqual(['PR reviewer', 'Release notes']);
    expect(templates[0]?.id).toMatch(/^tpl_/);
    expect(templates[0]?.providerId).toBe(fixtureId('prv', 'openai'));
  });

  it('creates an agent, saves the form as a template and clears the draft it came from', async () => {
    const mock = core();
    const draft = await mock.client.agents.saveDraft({ step: 'review', form: form('Iris') });
    const created = await mock.client.agents.create({
      form: form('Iris'),
      draftId: draft.value.id,
      saveAsTemplate: { name: 'PR reviewer' },
    });
    expect(created.value).toMatchObject({ name: 'Iris', providerId: PROVIDER, rev: 1 });
    expect(created.value.storage.outputDir).toBe('/home/you/Koda/agents/iris');
    expect(await mock.client.agents.draft({})).toBeNull();
    const names = (await mock.client.agents.templates({})).map((row) => row.name);
    expect(names[0]).toBe('PR reviewer 2');
  });

  it('refuses a taken name alone with agent.name_taken and a missing model with agent.invalid', async () => {
    const mock = core();
    expect(await code(mock.client.agents.create({ form: form('Nova') }))).toBe('agent.name_taken');
    expect(
      await code(mock.client.agents.create({ form: { ...form('Iris'), providerId: '' } })),
    ).toBe('agent.invalid');
    const { errors } = await mock.client.agents.validate({ step: 'identity', form: form('nová') });
    expect(errors).toEqual({ name: 'nameTaken' });
  });

  it('duplicates with " copy" and a fresh seed; renames, deletes and restores a template', async () => {
    const mock = core();
    const nova = fixtureId('agt', 'nova');
    const copy = await mock.client.agents.duplicate({ id: nova });
    expect(copy.value.name).toBe('Nova copy');
    expect(copy.value.mascot.seed).not.toBe(mock.state.agent(nova).mascot.seed);
    const [first] = await mock.client.agents.templates({});
    if (!first) throw new Error('no template');
    expect(
      await code(mock.client.agents.renameTemplate({ id: first.id, name: 'release NOTES' })),
    ).toBe('template.name_taken');
    await mock.client.agents.deleteTemplate({ id: first.id });
    expect(await mock.client.agents.templates({})).toHaveLength(1);
    await mock.client.agents.restoreTemplate({ id: first.id });
    expect(await mock.client.agents.templates({})).toHaveLength(2);
  });

  it('versions instructions on update and restores an older one as the newest', async () => {
    const mock = core();
    const nova = fixtureId('agt', 'nova');
    const before = mock.state.agent(nova);
    await mock.client.agents.update({
      id: nova,
      rev: before.rev,
      patch: { instructions: 'A second version of the instructions.' },
    });
    const versions = await mock.client.agents.instructionVersions({ id: nova });
    expect(versions.map((row) => row.version)).toEqual([2, 1]);
    const restored = await mock.client.agents.restoreInstructions({ id: nova, version: 1 });
    expect(restored.value.instructionsVersion).toBe(3);
    expect(restored.value.instructions).toBe(before.instructions);
  });

  it('app.chooseFolder answers the next demo folder after the current one', async () => {
    const mock = core();
    const answer = await mock.client.app.chooseFolder({ purpose: 'workspace' });
    expect(answer.value).toEqual({ path: '/home/you/Projects/acme' });
  });
});
