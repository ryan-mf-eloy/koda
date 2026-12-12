import { create } from 'zustand';
import type { Skill } from '@/domain';
import { isLegacyUnavailable, services } from '@/services';
import type { SkillPlacement } from '../lib/skills';

/** What the skill editor shows: a new skill (pre-placed) or an existing one. */
export type SkillEditorTarget =
  { kind: 'new'; placement: SkillPlacement } | { kind: 'edit'; id: string };

/**
 * The skill library for the session: served skills plus local creates, edits and deletes
 * (mock phase). Also holds which skill the editor drawer shows, so any screen can open it.
 */
interface SkillsState {
  /** `unavailable`: the Core does not serve the library yet ("Coming soon"). */
  status: 'idle' | 'loading' | 'ready' | 'unavailable';
  skills: Skill[];
  editor: SkillEditorTarget | null;
  /** Changes on every open, so the editor starts fresh even for the same target. */
  editorKey: number;
  load: () => Promise<void>;
  /** Adds or replaces a skill by id. */
  save: (skill: Skill) => void;
  /** Adds several new skills at once (a new agent's own skills). */
  add: (skills: Skill[]) => void;
  remove: (id: string) => void;
  openNew: (placement?: SkillPlacement) => void;
  openSkill: (id: string) => void;
  closeEditor: () => void;
}

let counter = 0;
/** A fresh id for a skill created in this session. */
export const newSkillId = () => `sk-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export const useSkillsStore = create<SkillsState>((set, get) => ({
  status: 'idle',
  skills: [],
  editor: null,
  editorKey: 0,
  load: async () => {
    if (get().status !== 'idle') return;
    set({ status: 'loading' });
    let served: Skill[];
    try {
      served = await services.skills.list();
    } catch (error) {
      if (!isLegacyUnavailable(error)) throw error;
      set({ status: 'unavailable' });
      return;
    }
    // Keep anything added while loading (a new agent's skills created before the first visit).
    set((state) => ({
      status: 'ready',
      skills: [
        ...served,
        ...state.skills.filter((skill) => !served.some((s) => s.id === skill.id)),
      ],
    }));
  },
  save: (skill) =>
    set((state) => ({
      skills: state.skills.some((item) => item.id === skill.id)
        ? state.skills.map((item) => (item.id === skill.id ? skill : item))
        : [...state.skills, skill],
    })),
  add: (skills) => set((state) => ({ skills: [...state.skills, ...skills] })),
  remove: (id) => set((state) => ({ skills: state.skills.filter((skill) => skill.id !== id) })),
  openNew: (placement = { scope: 'global' }) =>
    set((state) => ({ editor: { kind: 'new', placement }, editorKey: state.editorKey + 1 })),
  openSkill: (id) =>
    set((state) => ({ editor: { kind: 'edit', id }, editorKey: state.editorKey + 1 })),
  closeEditor: () => set({ editor: null }),
}));
