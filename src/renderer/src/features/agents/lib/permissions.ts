import type { AgentPermissions, PermissionMode } from '@/domain';

export const permissionModes: PermissionMode[] = ['ask', 'auto-edit', 'full-access', 'plan'];

export const permissionSwitches = [
  'canSendMessages',
  'canSpendMoney',
  'canDeleteFiles',
  'canPublish',
] as const satisfies readonly (keyof AgentPermissions)[];

export const audiences: AgentPermissions['audience'][] = ['only-me', 'workspace', 'anyone'];
