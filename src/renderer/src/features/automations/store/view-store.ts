import { create } from 'zustand';
import type { TemplateId } from '../lib/templates';

export type AutomationsTab = 'all' | 'scheduled' | 'event' | 'paused';

interface AutomationsViewState {
  tab: AutomationsTab;
  newOpen: boolean;
  /** Template to jump straight into (from the empty state). */
  newTemplate: TemplateId | null;
  setTab: (tab: AutomationsTab) => void;
  setNewOpen: (open: boolean, template?: TemplateId) => void;
}

/** List tab and the "New automation" dialog, reachable from ⌘K. */
export const useAutomationsView = create<AutomationsViewState>()((set) => ({
  tab: 'all',
  newOpen: false,
  newTemplate: null,
  setTab: (tab) => set({ tab }),
  setNewOpen: (newOpen, template) => set({ newOpen, newTemplate: template ?? null }),
}));
