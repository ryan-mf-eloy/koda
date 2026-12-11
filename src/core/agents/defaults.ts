import * as z from 'zod';
import { PermissionModeSchema } from '@koda/contracts/entities/common';
import { LocaleSchema } from '@koda/contracts/entities/settings';
import { AgentIdSchema } from '@koda/contracts/entities/agent';
import type { ChangeFeed, Db, SettingsRepository } from '../db';
import type {
  AgentConversations,
  AgentSettings,
  FolderTrust,
  IntegrationGrants,
  ModelCatalog,
  RunControl,
  SkillsPort,
} from './ports';

/**
 * M1 defaults of the ports this module needs, used by `compose` until each owner lands. Each is
 * the honest "nothing yet" value: no runs, no catalogue, no skills, no grants, no trusted folder.
 */

/** L06 conversations until P6 is wired: no DM can be opened yet (`null`), none to delete. */
export const noConversations: AgentConversations = {
  openDm: () => null,
  deleteDms: () => undefined,
};

/** L06 runs are M3: no agent has an active run. */
export const noRuns: RunControl = { activeRuns: () => 0, cancelRuns: () => undefined };

/** L04 is M2: every chosen model is `unknown`, nothing can be checked, no default model. */
export const unknownModels: ModelCatalog = { status: () => 'unknown', defaultChat: () => null };

/** L03 folder trust until P2 is wired: nothing outside the workspace folder is trusted. */
export const noTrustedFolders: FolderTrust = { isTrusted: () => false };

/** L12 skills are M4. */
export const noSkills: SkillsPort = {
  createMany: () => undefined,
  copy: () => undefined,
  disabledSkills: () => [],
  setDisabled: () => undefined,
  count: () => 0,
  enabledLibrarySkills: () => [],
  deleteForAgent: () => undefined,
};

/** L16 integration grants are M5. */
export const noGrants: IntegrationGrants = {
  list: () => [],
  set: () => undefined,
  copy: () => undefined,
};

function read<S extends z.ZodType>(
  settings: SettingsRepository,
  key: string,
  schema: S,
): z.infer<S> | undefined {
  const parsed = schema.safeParse(settings.get(key));
  return parsed.success ? parsed.data : undefined;
}

/**
 * The settings this module reads and the lead it writes, over the raw `settings` table, until the
 * L26 module (P5) offers a typed port with a transaction-scoped write. Values the registry schema
 * refuses read as the registry default; no row = default (L26 §5.1).
 */
export function settingsOverDb(deps: {
  db: Db;
  feed: ChangeFeed;
  settings: SettingsRepository;
  clock: { now(): number };
}): AgentSettings {
  const { db, feed, settings, clock } = deps;
  const upsert = db.conn.prepare(
    `insert into settings (key, value, updated_at, updated_by) values (?, ?, ?, ?)
     on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at,
     updated_by = excluded.updated_by`,
  );
  return {
    permissionMode: () => read(settings, 'permissionMode', PermissionModeSchema) ?? 'ask',
    agentLocale: () => read(settings, 'agentLocale', LocaleSchema) ?? 'en',
    workspaceFolder: () => read(settings, 'workspaceFolder', z.string().min(1)) ?? null,
    leadAgentId: () => read(settings, 'workspace.leadAgentId', AgentIdSchema) ?? null,
    setLeadAgentId(tx, agentId, principal) {
      upsert.run('workspace.leadAgentId', JSON.stringify(agentId), clock.now(), principal);
      feed.append(tx, [{ topic: 'settings', entityId: 'workspace.leadAgentId', op: 'upsert' }]);
    },
  };
}
