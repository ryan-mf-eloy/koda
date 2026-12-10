import { describe, expect, it } from 'vitest';
import type { AgentTemplate } from '@/domain';
import {
  agentToTemplate,
  applyTemplate,
  emptyForm,
  firstInvalidStep,
  formToAgent,
  formToTemplate,
  generateFromPrompt,
  isStepValid,
  validateStep,
} from './creation';

const mascot = { seed: 's', shape: 'circle', hue: 'coral', accessory: 'none' } as const;
const filled = () => ({
  ...emptyForm({ ...mascot }),
  prompt: 'Review every pull request in acme/web.',
  name: 'Iris',
  role: 'Reviewer',
  instructions: '# Role\nYou review pull requests carefully.',
});

describe('validateStep', () => {
  it('start needs a real description or a template', () => {
    expect(validateStep('start', emptyForm(mascot))).toEqual({ prompt: 'promptShort' });
    expect(isStepValid('start', { ...emptyForm(mascot), templateId: 'tpl-review' })).toBe(true);
    expect(isStepValid('start', filled())).toBe(true);
  });
  it('identity needs a unique name and a role', () => {
    expect(validateStep('identity', { ...filled(), name: ' ', role: '' })).toEqual({
      name: 'nameRequired',
      role: 'roleRequired',
    });
    expect(validateStep('identity', { ...filled(), name: 'x'.repeat(40) }).name).toBe('nameLong');
    expect(validateStep('identity', filled(), ['Nova', 'iris']).name).toBe('nameTaken');
    expect(isStepValid('identity', filled(), ['Nova'])).toBe(true);
  });
  it('brain needs a model and some instructions', () => {
    expect(validateStep('brain', { ...filled(), modelId: '', instructions: 'Hi' })).toEqual({
      modelId: 'modelRequired',
      instructions: 'instructionsShort',
    });
  });
  it('abilities is always valid; review collects every earlier error', () => {
    expect(isStepValid('abilities', emptyForm(mascot))).toBe(true);
    expect(Object.keys(validateStep('review', emptyForm(mascot))).sort()).toEqual(
      ['instructions', 'name', 'prompt', 'role'].sort(),
    );
    expect(firstInvalidStep({ ...filled(), role: '' })).toBe('identity');
    expect(firstInvalidStep(filled())).toBeNull();
  });
});

describe('templates and generation', () => {
  const template: AgentTemplate = {
    id: 'tpl-review',
    name: 'PR reviewer',
    role: 'Code review',
    description: 'Reviews diffs.',
    mascot: { ...mascot, hue: 'orchid' },
    skills: ['code-review', 'security'],
    savedAt: '2026-12-01T00:00:00Z',
  };
  it('applies identity, a starter brain and enables the template skills', () => {
    const form = applyTemplate(emptyForm(mascot), template);
    expect(form.templateId).toBe('tpl-review');
    expect(form.name).toBe('PR reviewer');
    expect(form.mascot.hue).toBe('orchid');
    expect(form.mascot.seed).not.toBe(template.mascot.seed);
    expect(form.modelId).toBe(emptyForm(mascot).modelId);
    // Without a library every template skill becomes one of the agent's own.
    expect(form.skills.map((s) => s.name)).toEqual(['code-review', 'security']);
    expect(form.skills[1]?.title).toBe('Security');
    expect(form.disabledSkills).toEqual([]);
    expect(isStepValid('brain', form)).toBe(true);
  });
  it('restores the saved brain and tools', () => {
    const tools = [{ integrationId: 'github', access: 'write' as const, requiresApproval: true }];
    const form = applyTemplate(emptyForm(mascot), {
      ...template,
      providerId: 'openai',
      modelId: 'gpt-6-astra',
      effort: 'high',
      instructions: '# Role\nSaved instructions.',
      tools,
    });
    expect(form).toMatchObject({
      providerId: 'openai',
      modelId: 'gpt-6-astra',
      effort: 'high',
      instructions: '# Role\nSaved instructions.',
      tools,
    });
    expect(form.tools[0]).not.toBe(tools[0]);
  });
  it('round-trips a form through a template', () => {
    const form = {
      ...filled(),
      effort: 'max' as const,
      skills: [
        {
          name: 'triage',
          title: 'Triage',
          description: '',
          instructions: '',
          files: [],
          tools: [],
        },
      ],
    };
    const saved = formToTemplate(form, '2026-12-10T00:00:00Z');
    expect(saved).toMatchObject({
      name: 'Iris',
      role: 'Reviewer',
      skills: ['triage'],
      savedAt: '2026-12-10T00:00:00Z',
      effort: 'max',
      modelId: form.modelId,
      instructions: form.instructions,
    });
    const again = applyTemplate(emptyForm(mascot), { ...saved, id: 'tpl-1' });
    expect(again.name).toBe('Iris');
    expect(again.effort).toBe('max');
    expect(again.skills.map((skill) => skill.name)).toEqual(['triage']);
  });
  it('saves an agent with its own skills only', () => {
    const agent = formToAgent(
      {
        ...filled(),
        skills: [
          {
            name: 'triage',
            title: 'Triage',
            description: '',
            instructions: '',
            files: [],
            tools: [],
          },
        ],
      },
      'iris',
      '2026-12-10T00:00:00Z',
    );
    expect(agentToTemplate(agent, 'now').skills).toEqual(['triage']);
    expect(agentToTemplate(agent, 'now', ['a', 'a', 'b']).skills).toEqual(['a', 'b']);
    expect(agentToTemplate({ ...agent, name: '  Iris ' }, 'now').name).toBe('Iris');
  });
  it('generates a valid identity and brain from the prompt', () => {
    const form = generateFromPrompt({
      ...emptyForm(mascot),
      prompt: 'Review pull requests and flag risky changes.',
    });
    expect(form.role).toBe('Reviewer');
    expect(isStepValid('identity', form)).toBe(true);
    expect(isStepValid('brain', form)).toBe(true);
  });
  it('builds an agent with ids derived from its own id', () => {
    const agent = formToAgent(
      {
        ...filled(),
        links: ['https://docs.acme.dev'],
        skills: [
          {
            name: 'triage',
            title: 'Triage',
            description: '',
            instructions: '',
            files: [],
            tools: [],
          },
        ],
      },
      'iris',
      '2026-12-10T00:00:00Z',
    );
    expect(agent.id).toBe('iris');
    expect(agent.knowledge[0]).toMatchObject({ kind: 'link', status: 'indexing' });
    expect(agent.skills).toHaveLength(1);
    expect(agent.skills.every((skill) => skill.id.startsWith('iris-'))).toBe(true);
    expect(agent.skills.every((skill) => skill.scope === 'agent' && skill.agentId === 'iris')).toBe(
      true,
    );
  });
});
