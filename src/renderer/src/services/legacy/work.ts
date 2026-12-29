import type { Automation, ID, InboxItem, Skill, Task, TaskWorkflow } from '@/domain';
import { automations } from '@/mocks/automations';
import { inboxItems } from '@/mocks/inbox';
import { skills } from '@/mocks/skills';
import { tasks } from '@/mocks/tasks';
import { taskWorkflow } from '@/mocks/workflow';
import { currentDataLayer } from '../data/runtime';
import type { KodaTarget } from '../target';
import { unavailable } from './unavailable';

/**
 * What is left of `KodaServices` (L30 §5.3): the reads of the screens that move to the Core with M7
 * (tasks, automations, inbox, skill library). Everything else reads a procedure. This file goes
 * with the last of these screens.
 */
export interface LegacyWork {
  skills: { list(): Promise<Skill[]> };
  tasks: {
    list(): Promise<Task[]>;
    get(id: ID): Promise<Task | undefined>;
    /** States, labels and automation rules of the team's workflow. */
    workflow(): Promise<TaskWorkflow>;
  };
  automations: { list(): Promise<Automation[]>; get(id: ID): Promise<Automation | undefined> };
  inbox: { list(): Promise<InboxItem[]> };
}

const ok = <T>(value: T): Promise<T> => Promise.resolve(value);
const none = () => Promise.reject(unavailable());

function listTasks() {
  const transport = currentDataLayer()?.transport;
  if (transport && transport.kind !== 'mock') return ok([]);
  return transport?.readMockTasks?.() ?? ok(structuredClone(tasks));
}

const fixtures: LegacyWork = {
  skills: { list: () => ok(skills) },
  tasks: {
    list: listTasks,
    get: async (id) => (await listTasks()).find((task) => task.id === id),
    workflow: () => ok(taskWorkflow),
  },
  automations: {
    list: () => ok(automations),
    get: (id) => ok(automations.find((automation) => automation.id === id)),
  },
  inbox: { list: () => ok(inboxItems) },
};

/** The web demo has fixtures. The desktop and the PWA have none, so every read is unavailable. */
export function legacyServices(target: KodaTarget): LegacyWork {
  if (target === 'web') return fixtures;
  return {
    skills: { list: none },
    tasks: { list: none, get: none, workflow: none },
    automations: { list: none, get: none },
    inbox: { list: none },
  };
}
