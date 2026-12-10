import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Agent } from '@/domain';
import { sectionFields, type EditorSection } from '../lib/sections';

/** Editor-only settings that are not part of the shared Agent shape yet. */
export interface AgentDraft extends Agent {
  fallbackModelId: string | null;
  temperature: number;
  maxOutputTokens: number;
  autoCompact: boolean;
}

export function toDraft(agent: Agent): AgentDraft {
  const extra = agent as Partial<AgentDraft>;
  return {
    ...agent,
    fallbackModelId: extra.fallbackModelId ?? null,
    temperature: extra.temperature ?? 0.7,
    maxOutputTokens: extra.maxOutputTokens ?? 16_000,
    autoCompact: extra.autoCompact ?? true,
  };
}

export interface DraftState {
  original: AgentDraft;
  draft: AgentDraft;
  /** Replace one field of the draft. */
  set: <K extends keyof AgentDraft>(key: K, value: AgentDraft[K]) => void;
  /** Derive the next draft from the current one. */
  update: (recipe: (draft: AgentDraft) => AgentDraft) => void;
  /**
   * A change that takes effect at once (files deleted on disk, cache cleared): applied to the saved
   * state and the draft alike, so it never shows as an unsaved edit.
   */
  apply: (recipe: (agent: AgentDraft) => AgentDraft) => void;
  /** Throw away local edits. */
  discard: () => void;
  /** Accept the draft as the new saved state and return it. */
  commit: () => AgentDraft;
}

export type DraftStore = StoreApi<DraftState>;

export function createDraftStore(agent: Agent): DraftStore {
  const initial = toDraft(agent);
  return createStore<DraftState>((set, get) => ({
    original: initial,
    draft: initial,
    set: (key, value) => set((state) => ({ draft: { ...state.draft, [key]: value } })),
    update: (recipe) => set((state) => ({ draft: recipe(state.draft) })),
    apply: (recipe) =>
      set((state) => ({ original: recipe(state.original), draft: recipe(state.draft) })),
    discard: () => set((state) => ({ draft: state.original })),
    commit: () => {
      const { draft } = get();
      set({ original: draft });
      return draft;
    },
  }));
}

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** Keys whose draft value differs from the saved value. */
export function changedKeys(state: Pick<DraftState, 'original' | 'draft'>): (keyof AgentDraft)[] {
  const keys = new Set([...Object.keys(state.original), ...Object.keys(state.draft)]) as Set<
    keyof AgentDraft
  >;
  return [...keys].filter((key) => !same(state.original[key], state.draft[key]));
}

export function isDirty(state: Pick<DraftState, 'original' | 'draft'>): boolean {
  return state.original !== state.draft && changedKeys(state).length > 0;
}

const modelExtras: (keyof AgentDraft)[] = [
  'fallbackModelId',
  'temperature',
  'maxOutputTokens',
  'autoCompact',
];

/** Sections that contain at least one unsaved change. */
export function dirtySections(state: Pick<DraftState, 'original' | 'draft'>): Set<EditorSection> {
  const changed = new Set(changedKeys(state));
  const result = new Set<EditorSection>();
  for (const [section, fields] of Object.entries(sectionFields) as [
    EditorSection,
    (keyof AgentDraft)[],
  ][]) {
    const all = section === 'model' ? [...fields, ...modelExtras] : fields;
    if (all.some((field) => changed.has(field))) result.add(section);
  }
  return result;
}
