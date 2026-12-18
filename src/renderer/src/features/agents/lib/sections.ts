import type { Agent } from '@/domain';

export const editorSections = [
  'overview',
  'identity',
  'instructions',
  'model',
  'memory',
  'knowledge',
  'tools',
  'skills',
  'routines',
  'artifacts',
  'storage',
  'permissions',
  'danger',
] as const;

export type EditorSection = (typeof editorSections)[number];

export function isEditorSection(value: string | null): value is EditorSection {
  return value !== null && (editorSections as readonly string[]).includes(value);
}

export function editorLocation(params: URLSearchParams): {
  section: EditorSection;
  audience: boolean;
} {
  const audience = params.get('dialog') === 'audience';
  const raw = params.get('section');
  const section = isEditorSection(raw) ? raw : 'overview';
  return { section: audience ? 'permissions' : section, audience };
}

/** Which agent fields each section edits — used to mark sections with unsaved changes. */
export const sectionFields: Partial<Record<EditorSection, (keyof Agent)[]>> = {
  identity: ['name', 'role', 'description', 'mascot'],
  instructions: ['instructions'],
  model: ['providerId', 'modelId', 'effort'],
  memory: ['memory', 'memoryEnabled'],
  knowledge: ['knowledge'],
  tools: ['tools'],
  skills: ['disabledSkills'],
  routines: ['routines'],
  artifacts: ['artifacts'],
  storage: ['storage'],
  permissions: ['permissions'],
};
