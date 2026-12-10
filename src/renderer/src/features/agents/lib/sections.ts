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
  'permissions',
  'danger',
] as const;

export type EditorSection = (typeof editorSections)[number];

export function isEditorSection(value: string | null): value is EditorSection {
  return value !== null && (editorSections as readonly string[]).includes(value);
}

/** Which agent fields each section edits — used to mark sections with unsaved changes. */
export const sectionFields: Partial<Record<EditorSection, (keyof Agent)[]>> = {
  identity: ['name', 'role', 'description', 'mascot'],
  instructions: ['instructions'],
  model: ['providerId', 'modelId', 'effort'],
  memory: ['memory', 'memoryEnabled'],
  knowledge: ['knowledge'],
  tools: ['tools'],
  skills: ['skills'],
  routines: ['routines'],
  artifacts: ['artifacts'],
  permissions: ['permissions'],
};
