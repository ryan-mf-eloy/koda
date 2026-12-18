import type { TaskPriority } from '@/domain';

/**
 * Activity entries created in the app are stored as codes and rendered in the current language;
 * entries that came with the data are free text.
 */
export const eventCode = {
  created: '::created',
  /** A state id; old entries carry a kind, which resolves to the first state of that kind. */
  status: (stateId: string) => `::status:${stateId}`,
  assigned: (agentId: string) => `::assigned:${agentId}`,
  priority: (priority: TaskPriority) => `::priority:${priority}`,
} as const;
