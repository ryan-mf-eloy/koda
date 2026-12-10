import type {
  Agent,
  AgentTemplate,
  AgentToolGrant,
  MascotSpec,
  ReasoningEffort,
  Skill,
} from '@/domain';
import { defaultStorage } from './storage';

export const creationSteps = ['start', 'identity', 'brain', 'abilities', 'review'] as const;
export type CreationStep = (typeof creationSteps)[number];

export interface CreationForm {
  prompt: string;
  templateId: string | null;
  name: string;
  role: string;
  description: string;
  mascot: MascotSpec;
  providerId: string;
  modelId: string;
  effort: ReasoningEffort;
  instructions: string;
  tools: AgentToolGrant[];
  skills: Skill[];
  links: string[];
  files: { name: string; sizeBytes: number }[];
}

/** Field → i18n key of the error (inside `create.errors`). */
export type StepErrors = Partial<Record<keyof CreationForm, string>>;

export const NAME_MAX = 32;

/**
 * Validates one step. `takenNames` are existing agent names (case-insensitive),
 * so two agents never share a name.
 */
export function validateStep(
  step: CreationStep,
  form: CreationForm,
  takenNames: string[] = [],
): StepErrors {
  const errors: StepErrors = {};
  if (step === 'start') {
    if (!form.templateId && form.prompt.trim().length < 12) errors.prompt = 'promptShort';
  }
  if (step === 'identity') {
    const name = form.name.trim();
    if (!name) errors.name = 'nameRequired';
    else if (name.length > NAME_MAX) errors.name = 'nameLong';
    else if (takenNames.some((taken) => taken.toLowerCase() === name.toLowerCase()))
      errors.name = 'nameTaken';
    if (!form.role.trim()) errors.role = 'roleRequired';
  }
  if (step === 'brain') {
    if (!form.modelId) errors.modelId = 'modelRequired';
    if (form.instructions.trim().length < 20) errors.instructions = 'instructionsShort';
  }
  if (step === 'review') {
    for (const earlier of creationSteps.slice(0, -1)) {
      Object.assign(errors, validateStep(earlier, form, takenNames));
    }
  }
  return errors;
}

export function isStepValid(
  step: CreationStep,
  form: CreationForm,
  takenNames: string[] = [],
): boolean {
  return Object.keys(validateStep(step, form, takenNames)).length === 0;
}

/** First step with an error, used to jump back from Review. */
export function firstInvalidStep(
  form: CreationForm,
  takenNames: string[] = [],
): CreationStep | null {
  return creationSteps.slice(0, -1).find((step) => !isStepValid(step, form, takenNames)) ?? null;
}

export const defaultSkillCatalog = (): Skill[] => [
  { id: 'new-s1', name: 'web-research', description: '', enabled: false, source: 'built-in' },
  { id: 'new-s2', name: 'write-tests', description: '', enabled: false, source: 'built-in' },
  { id: 'new-s3', name: 'code-review', description: '', enabled: false, source: 'built-in' },
  { id: 'new-s4', name: 'status-update', description: '', enabled: false, source: 'library' },
  { id: 'new-s5', name: 'release-notes', description: '', enabled: false, source: 'library' },
  { id: 'new-s6', name: 'ux-copy', description: '', enabled: false, source: 'library' },
];

export function emptyForm(mascot: MascotSpec): CreationForm {
  return {
    prompt: '',
    templateId: null,
    name: '',
    role: '',
    description: '',
    mascot,
    providerId: 'anthropic',
    modelId: 'claude-sonnet-5-5',
    effort: 'medium',
    instructions: '',
    tools: [
      { integrationId: 'github', access: 'read', requiresApproval: true },
      { integrationId: 'slack', access: 'off', requiresApproval: true },
      { integrationId: 'linear', access: 'off', requiresApproval: true },
      { integrationId: 'notion', access: 'off', requiresApproval: true },
    ],
    skills: defaultSkillCatalog(),
    links: [],
    files: [],
  };
}

/** Applies a template: identity, a starter instruction and the template's skills switched on. */
export function applyTemplate(form: CreationForm, template: AgentTemplate): CreationForm {
  const known = form.skills.map((skill) => skill.name);
  const extra = template.skills
    .filter((name) => !known.includes(name))
    .map<Skill>((name, i) => ({
      id: `tpl-s${i}`,
      name,
      description: '',
      enabled: true,
      source: 'library',
    }));
  return {
    ...form,
    templateId: template.id,
    name: template.id === 't-blank' ? '' : template.name,
    role: template.role,
    description: template.description,
    mascot: { ...template.mascot, seed: `${template.mascot.seed}-${Date.now().toString(36)}` },
    instructions: `# Role\n${template.description}\n\n# How you work\n- Ask before anything that sends, spends, deletes or publishes.\n- Lead with the outcome, then the details.`,
    skills: [
      ...form.skills.map((skill) => ({ ...skill, enabled: template.skills.includes(skill.name) })),
      ...extra,
    ],
  };
}

/** Builds the Agent record from a finished form. */
export function formToAgent(form: CreationForm, id: string, now: string): Agent {
  return {
    id,
    name: form.name.trim(),
    role: form.role.trim(),
    description: form.description.trim(),
    mascot: form.mascot,
    mood: 'idle',
    providerId: form.providerId,
    modelId: form.modelId,
    effort: form.effort,
    instructions: form.instructions,
    memoryEnabled: true,
    memory: [],
    knowledge: [
      ...form.files.map((file, i) => ({
        id: `${id}-k${i + 1}`,
        kind: 'file' as const,
        name: file.name,
        location: `~/Koda/knowledge/${file.name}`,
        sizeBytes: file.sizeBytes,
        status: 'indexing' as const,
        progress: 0.1,
        addedAt: now,
      })),
      ...form.links.map((link, i) => ({
        id: `${id}-l${i + 1}`,
        kind: 'link' as const,
        name: link.replace(/^https?:\/\//, ''),
        location: link,
        status: 'indexing' as const,
        progress: 0.05,
        addedAt: now,
      })),
    ],
    tools: form.tools,
    skills: form.skills.map((skill, i) => ({ ...skill, id: `${id}-s${i + 1}` })),
    routines: [],
    artifacts: [],
    storage: defaultStorage(form.name.trim() || id),
    permissions: {
      mode: 'ask',
      canSendMessages: false,
      canSpendMoney: false,
      canDeleteFiles: false,
      canPublish: false,
      audience: 'only-me',
    },
    recentActivity: [],
    contextUsage: 0,
    workingCount: 0,
    createdAt: now,
  };
}

/** Simulated "Generate": derives a name, role and instructions from the description. */
export function generateFromPrompt(form: CreationForm): CreationForm {
  const prompt = form.prompt.trim();
  const lower = prompt.toLowerCase();
  const guess = [
    {
      match: /(review|pull request|pr\b)/,
      name: 'Iris',
      role: 'Reviewer',
      shape: 'cloud',
      hue: 'orchid' as const,
      skills: ['code-review'],
    },
    {
      match: /(test|bug|code|build|ship)/,
      name: 'Forge',
      role: 'Builder',
      shape: 'square',
      hue: 'moss' as const,
      skills: ['write-tests', 'code-review'],
    },
    {
      match: /(research|compare|sources|market)/,
      name: 'Atlas',
      role: 'Research',
      shape: 'drop',
      hue: 'sky' as const,
      skills: ['web-research'],
    },
    {
      match: /(design|copy|ui|screen)/,
      name: 'Muse',
      role: 'Design',
      shape: 'star',
      hue: 'coral' as const,
      skills: ['ux-copy'],
    },
    {
      match: /(mail|inbox|calendar|meeting)/,
      name: 'Wren',
      role: 'Assistant',
      shape: 'circle',
      hue: 'lagoon' as const,
      skills: ['status-update'],
    },
  ].find((entry) => entry.match.test(lower)) ?? {
    name: 'Orbit',
    role: 'Assistant',
    shape: 'bean',
    hue: 'honey' as const,
    skills: ['web-research'],
  };
  const firstSentence = `${prompt.split(/[.!?\n]/)[0]?.trim() ?? prompt}.`;
  return {
    ...form,
    name: form.name || guess.name,
    role: form.role || guess.role,
    description: form.description || firstSentence,
    skills: form.skills.map((skill) =>
      guess.skills.includes(skill.name) ? { ...skill, enabled: true } : skill,
    ),
    mascot: {
      ...form.mascot,
      shape: guess.shape as MascotSpec['shape'],
      hue: guess.hue,
    },
    instructions: `# Role\nYou are ${form.name || guess.name}. ${prompt}\n\n# How you work\n- Start with a short plan and confirm it when the task is ambiguous.\n- Ask before anything that sends, spends, deletes or publishes.\n- Report the outcome first, then at most three bullets of detail.\n\n# Tone\nClear, friendly and brief.`,
  };
}
