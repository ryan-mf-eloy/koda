import { kernelInit } from './20261211000000_kernel_init';
import { kernelM1 } from './20261214000000_kernel_m1';
import { dbBlobs } from './20261214000100_db_blobs';
import { secretsInit } from './20261214000200_secrets_init';
import { settingsProfile } from './20261214000300_settings_profile';
import { agentsInit } from './20261214000400_agents_init';
import { engineConversations } from './20261214000500_engine_conversations';
import { searchInit } from './20261214000600_search_init';
import { searchTrigramFold } from './20261214000800_search_trigram_fold';
import { inboxInit } from './20261214000700_inbox_init';
import { providersInit } from './20261218000000_providers_init';
import { modelDefaults } from './20261218000100_model_defaults';
import { usageInit } from './20261218000200_usage_init';
import type { Migration } from './types';

export type { Migration } from './types';

/** Every migration this binary knows, in any order (the runner sorts by id). */
export const MIGRATIONS: readonly Migration[] = [
  kernelInit,
  kernelM1,
  dbBlobs,
  secretsInit,
  settingsProfile,
  agentsInit,
  engineConversations,
  searchInit,
  inboxInit,
  searchTrigramFold,
  providersInit,
  modelDefaults,
  usageInit,
];

/** The newest migration id: the `schema.head` of a database this binary has migrated. */
export const SCHEMA_HEAD: string = MIGRATIONS.map((m) => m.id).reduce((a, b) => (a > b ? a : b));
