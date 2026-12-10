import { create } from 'zustand';
import type { TaskLabel, TaskStatus, TaskWorkflow, WorkflowState, WorkflowTrigger } from '@/domain';
import { canRemoveState, defaultState, orderedStates } from '../lib/workflow';
import { useTasksStore } from './tasks-store';

interface WorkflowStoreState extends TaskWorkflow {
  seeded: boolean;
  /** Loads the fixture once; later calls keep local edits. */
  seed: (workflow: TaskWorkflow) => void;
  addState: (input: Omit<WorkflowState, 'id'>) => WorkflowState;
  updateState: (id: string, patch: Partial<Omit<WorkflowState, 'id' | 'category'>>) => void;
  /** Moves a state before another one of the same kind (`null` = last of its kind). */
  reorderState: (id: string, beforeId: string | null) => void;
  /**
   * Removes a state and moves its tasks to `moveToId` (default: the first remaining state of the
   * same kind). Rules that pointed at it are switched off. No-op for the last state of a kind.
   */
  removeState: (id: string, moveToId?: string) => void;
  addLabel: (input: Omit<TaskLabel, 'id'>) => TaskLabel;
  /** Renaming a label renames it on every task. */
  updateLabel: (id: string, patch: Partial<Omit<TaskLabel, 'id'>>) => void;
  /** Removes the label from the catalogue and from every task. */
  removeLabel: (id: string) => void;
  setRule: (trigger: WorkflowTrigger, stateId: string | null) => void;
}

let counter = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++counter}`;

/** The team's workflow: states, labels and automation rules. Tasks follow edits made here. */
export const useWorkflowStore = create<WorkflowStoreState>()((set, get) => ({
  states: [],
  labels: [],
  rules: [],
  seeded: false,
  seed: (workflow) => {
    if (get().seeded) return;
    set({ ...workflow, states: orderedStates(workflow.states), seeded: true });
  },
  addState: (input) => {
    const state: WorkflowState = { ...input, id: uid('state') };
    set((current) => ({ states: orderedStates([...current.states, state]) }));
    return state;
  },
  updateState: (id, patch) =>
    set((current) => ({
      states: current.states.map((state) => (state.id === id ? { ...state, ...patch } : state)),
    })),
  reorderState: (id, beforeId) =>
    set((current) => {
      const moving = current.states.find((state) => state.id === id);
      if (!moving || id === beforeId) return current;
      const rest = current.states.filter((state) => state.id !== id);
      const before = rest.find((state) => state.id === beforeId);
      if (before && before.category !== moving.category) return current;
      const index = before ? rest.indexOf(before) : rest.length;
      return { states: orderedStates([...rest.slice(0, index), moving, ...rest.slice(index)]) };
    }),
  removeState: (id, moveToId) => {
    const { states } = get();
    const removed = states.find((state) => state.id === id);
    if (!removed || !canRemoveState(states, id)) return;
    const remaining = states.filter((state) => state.id !== id);
    const target =
      remaining.find((state) => state.id === moveToId) ?? defaultState(remaining, removed.category);
    useTasksStore.setState((tasks) => ({
      tasks: tasks.tasks.map((task) =>
        (task.stateId ?? defaultState(states, task.status).id) === id
          ? { ...task, stateId: target.id, status: target.category }
          : task,
      ),
    }));
    set((current) => ({
      states: remaining,
      rules: current.rules.map((rule) => (rule.stateId === id ? { ...rule, stateId: null } : rule)),
    }));
  },
  addLabel: (input) => {
    const label: TaskLabel = { ...input, id: uid('label') };
    set((current) => ({ labels: [...current.labels, label] }));
    return label;
  },
  updateLabel: (id, patch) => {
    const previous = get().labels.find((label) => label.id === id);
    if (!previous) return;
    if (patch.name && patch.name !== previous.name) {
      const next = patch.name;
      useTasksStore.setState((tasks) => ({
        tasks: tasks.tasks.map((task) =>
          task.labels.includes(previous.name)
            ? {
                ...task,
                labels: [...new Set(task.labels.map((l) => (l === previous.name ? next : l)))],
              }
            : task,
        ),
      }));
    }
    set((current) => ({
      labels: current.labels.map((label) => (label.id === id ? { ...label, ...patch } : label)),
    }));
  },
  removeLabel: (id) => {
    const removed = get().labels.find((label) => label.id === id);
    if (!removed) return;
    useTasksStore.setState((tasks) => ({
      tasks: tasks.tasks.map((task) =>
        task.labels.includes(removed.name)
          ? { ...task, labels: task.labels.filter((label) => label !== removed.name) }
          : task,
      ),
    }));
    set((current) => ({ labels: current.labels.filter((label) => label.id !== id) }));
  },
  setRule: (trigger, stateId) =>
    set((current) => ({
      rules: current.rules.some((rule) => rule.trigger === trigger)
        ? current.rules.map((rule) => (rule.trigger === trigger ? { ...rule, stateId } : rule))
        : [...current.rules, { trigger, stateId }],
    })),
}));

/** Kind of a state id, for callers that only need to know whether work is open or closed. */
export function categoryOf(stateId: string, fallback: TaskStatus): TaskStatus {
  return (
    useWorkflowStore.getState().states.find((state) => state.id === stateId)?.category ?? fallback
  );
}
