import { create } from 'zustand';
import type { TaskStatus } from '@/domain';
import {
  emptyFilters,
  toggleFilter,
  type FilterKey,
  type GroupBy,
  type TaskFilters,
} from '../lib/filters';

export type TasksView = 'board' | 'list';

interface TasksViewState {
  view: TasksView;
  query: string;
  filters: TaskFilters;
  groupBy: GroupBy;
  showClosed: boolean;
  collapsedGroups: string[];
  newTaskOpen: boolean;
  /** Column the new task starts in (set by a column's `+`). */
  newTaskStatus: TaskStatus;
  setView: (view: TasksView) => void;
  setQuery: (query: string) => void;
  toggle: <K extends FilterKey>(key: K, value: TaskFilters[K][number]) => void;
  clearFilters: () => void;
  setGroupBy: (groupBy: GroupBy) => void;
  setShowClosed: (show: boolean) => void;
  toggleGroup: (id: string) => void;
  setNewTaskOpen: (open: boolean, status?: TaskStatus) => void;
}

/** How the user is looking at the tasks (not the tasks themselves). */
export const useTasksView = create<TasksViewState>()((set) => ({
  view: 'board',
  query: '',
  filters: emptyFilters,
  groupBy: 'status',
  showClosed: false,
  collapsedGroups: [],
  newTaskOpen: false,
  newTaskStatus: 'planned',
  setView: (view) => set({ view }),
  setQuery: (query) => set({ query }),
  toggle: (key, value) => set((state) => ({ filters: toggleFilter(state.filters, key, value) })),
  clearFilters: () => set({ filters: emptyFilters, query: '' }),
  setGroupBy: (groupBy) => set({ groupBy, collapsedGroups: [] }),
  setShowClosed: (showClosed) => set({ showClosed }),
  toggleGroup: (id) =>
    set((state) => ({
      collapsedGroups: state.collapsedGroups.includes(id)
        ? state.collapsedGroups.filter((group) => group !== id)
        : [...state.collapsedGroups, id],
    })),
  setNewTaskOpen: (newTaskOpen, status) =>
    set((state) => ({
      newTaskOpen,
      newTaskStatus: status ?? (newTaskOpen ? 'planned' : state.newTaskStatus),
    })),
}));
