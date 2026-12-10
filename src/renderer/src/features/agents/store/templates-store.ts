import { create } from 'zustand';
import type { AgentTemplate } from '@/domain';
import { services } from '@/services';
import type { TemplateInput } from '../lib/creation';

/** Longest template name we keep. */
export const TEMPLATE_NAME_MAX = 48;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** `name`, or `name 2`, `name 3`… — the first one no other template uses (case-insensitive). */
export function uniqueTemplateName(
  name: string,
  templates: AgentTemplate[],
  ignoreId?: string,
): string {
  const root = name.trim().slice(0, TEMPLATE_NAME_MAX).trim();
  const taken = (candidate: string) =>
    templates.some((item) => item.id !== ignoreId && sameName(item.name, candidate));
  let candidate = root;
  for (let n = 2; taken(candidate); n++) candidate = `${root} ${n}`;
  return candidate;
}

/** Newest first; ties keep their order. */
const newestFirst = (templates: AgentTemplate[]) =>
  [...templates].sort((a, b) => b.savedAt.localeCompare(a.savedAt));

let counter = 0;
const newTemplateId = () => `tpl-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/**
 * The user's saved templates for the session: served ones plus local saves, renames and deletes
 * (mock phase). Always newest first; names are unique.
 */
interface TemplatesState {
  status: 'idle' | 'loading' | 'ready';
  templates: AgentTemplate[];
  load: () => Promise<void>;
  /** Saves a new template; a taken name gets a number (`Reviewer 2`). */
  save: (input: TemplateInput) => AgentTemplate;
  /** Renames; empty names are ignored and taken ones get a number. */
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  /** Puts a removed template back (undo). */
  restore: (template: AgentTemplate) => void;
}

export const useTemplatesStore = create<TemplatesState>((set, get) => ({
  status: 'idle',
  templates: [],
  load: async () => {
    if (get().status !== 'idle') return;
    set({ status: 'loading' });
    const served = await services.agents.templates();
    // Keep anything saved while loading.
    set((state) => ({
      status: 'ready',
      templates: newestFirst([
        ...state.templates,
        ...served.filter((item) => !state.templates.some((own) => own.id === item.id)),
      ]),
    }));
  },
  save: (input) => {
    const templates = get().templates;
    const template: AgentTemplate = {
      ...input,
      id: newTemplateId(),
      name: uniqueTemplateName(input.name.trim() || input.role.trim() || 'Template', templates),
    };
    set({ templates: newestFirst([template, ...templates]) });
    return template;
  },
  rename: (id, name) => {
    if (!name.trim()) return;
    set((state) => ({
      templates: state.templates.map((item) =>
        item.id === id ? { ...item, name: uniqueTemplateName(name, state.templates, id) } : item,
      ),
    }));
  },
  remove: (id) => set((state) => ({ templates: state.templates.filter((item) => item.id !== id) })),
  restore: (template) =>
    set((state) =>
      state.templates.some((item) => item.id === template.id)
        ? state
        : { templates: newestFirst([...state.templates, template]) },
    ),
}));
