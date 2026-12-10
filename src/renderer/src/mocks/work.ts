import type { Automation, InboxItem, Task } from '@/domain';

/** Owned by features/tasks, features/automations and features/inbox. */
export const tasks: Task[] = [];
export const automations: Automation[] = [];
export const inboxItems: InboxItem[] = [];
