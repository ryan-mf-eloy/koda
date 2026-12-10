import { create } from 'zustand';
import type { Agent, Task, TaskEvent, TaskPriority, TaskStatus } from '@/domain';
import { eventCode, nextTaskKey } from '../lib/meta';
import { moveTask } from '../lib/move';

export interface NewTaskInput {
  title: string;
  description: string;
  assigneeAgentId?: string;
  priority: TaskPriority;
  labels: string[];
  status: TaskStatus;
}

interface TasksState {
  tasks: Task[];
  agents: Agent[];
  seeded: boolean;
  /** Loads fixtures once; later calls keep local edits. */
  seed: (tasks: Task[], agents: Agent[]) => void;
  move: (id: string, status: TaskStatus, beforeId: string | null) => void;
  /** Edits a task; status/assignee/priority changes are logged as by `actor` (default: the user). */
  update: (
    id: string,
    patch: Partial<Omit<Task, 'id' | 'events'>>,
    actor?: TaskEvent['actor'],
  ) => void;
  add: (input: NewTaskInput) => Task;
  comment: (id: string, text: string, actor?: TaskEvent['actor']) => void;
  toggleSubtask: (id: string, subtaskId: string) => void;
  addSubtask: (id: string, title: string) => void;
}

let counter = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++counter}`;
const now = () => new Date().toISOString();

const userEvent = (text: string, actor: TaskEvent['actor'] = { kind: 'user' }): TaskEvent => ({
  id: uid('ev'),
  at: now(),
  actor,
  text,
});

function withEvent(task: Task, event: TaskEvent): Task {
  return { ...task, events: [...task.events, event], updatedAt: event.at };
}

/** Task board state: the single source the board, list and drawer read from. */
export const useTasksStore = create<TasksState>()((set, get) => ({
  tasks: [],
  agents: [],
  seeded: false,
  seed: (tasks, agents) => {
    if (get().seeded) {
      set({ agents });
      return;
    }
    set({ tasks, agents, seeded: true });
  },
  move: (id, status, beforeId) =>
    set((state) => {
      const current = state.tasks.find((task) => task.id === id);
      if (!current) return state;
      const changed = current.status !== status;
      const patch: Partial<Task> = changed
        ? {
            events: [...current.events, userEvent(eventCode.status(status))],
            updatedAt: now(),
            waitingReason: status === 'needs-you' ? current.waitingReason : undefined,
          }
        : {};
      const tasks = moveTask(state.tasks, id, status, beforeId, patch);
      return tasks === state.tasks ? state : { tasks };
    }),
  update: (id, patch, actor) =>
    set((state) => ({
      tasks: state.tasks.map((task) => {
        if (task.id !== id) return task;
        let next: Task = { ...task, ...patch, updatedAt: now() };
        if (patch.status && patch.status !== task.status) {
          next = withEvent(next, userEvent(eventCode.status(patch.status), actor));
        }
        if ('assigneeAgentId' in patch && patch.assigneeAgentId !== task.assigneeAgentId) {
          next = withEvent(next, userEvent(eventCode.assigned(patch.assigneeAgentId ?? ''), actor));
        }
        if (patch.priority && patch.priority !== task.priority) {
          next = withEvent(next, userEvent(eventCode.priority(patch.priority), actor));
        }
        return next;
      }),
    })),
  add: (input) => {
    const at = now();
    const task: Task = {
      id: uid('task'),
      key: nextTaskKey(get().tasks),
      title: input.title,
      description: input.description,
      status: input.status,
      priority: input.priority,
      assigneeAgentId: input.assigneeAgentId,
      labels: input.labels,
      subtasks: [],
      links: [],
      events: [userEvent(eventCode.created)],
      source: 'koda',
      createdAt: at,
      updatedAt: at,
    };
    set((state) => ({ tasks: [task, ...state.tasks] }));
    return task;
  },
  comment: (id, text, actor = { kind: 'user' }) =>
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.id === id ? withEvent(task, { id: uid('ev'), at: now(), actor, text }) : task,
      ),
    })),
  toggleSubtask: (id, subtaskId) =>
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.id === id
          ? {
              ...task,
              updatedAt: now(),
              subtasks: task.subtasks.map((subtask) =>
                subtask.id === subtaskId ? { ...subtask, done: !subtask.done } : subtask,
              ),
            }
          : task,
      ),
    })),
  addSubtask: (id, title) =>
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.id === id
          ? {
              ...task,
              updatedAt: now(),
              subtasks: [...task.subtasks, { id: uid('sub'), title, done: false }],
            }
          : task,
      ),
    })),
}));
