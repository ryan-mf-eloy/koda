import { describe, expect, it } from 'vitest';
import type { AgentTemplate } from '@/domain';
import {
  applyTemplate,
  emptyForm,
  firstInvalidStep,
  formToAgent,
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
    expect(isStepValid('start', { ...emptyForm(mascot), templateId: 't-builder' })).toBe(true);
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
    id: 't-reviewer',
    name: 'Reviewer',
    role: 'Code review',
    category: 'engineering',
    description: 'Reviews diffs.',
    mascot: { ...mascot, hue: 'orchid' },
    skills: ['code-review', 'security'],
  };
  it('applies identity, instructions and enables the template skills', () => {
    const form = applyTemplate(emptyForm(mascot), template);
    expect(form.templateId).toBe('t-reviewer');
    expect(form.name).toBe('Reviewer');
    expect(form.mascot.hue).toBe('orchid');
    // Without a library every template skill becomes one of the agent's own.
    expect(form.skills.map((s) => s.name)).toEqual(['code-review', 'security']);
    expect(form.skills[1]?.title).toBe('Security');
    expect(form.disabledSkills).toEqual([]);
    expect(isStepValid('brain', form)).toBe(true);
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
