import { mockServices } from './mock';
import type { KodaServices } from './types';

export type { AgentActivityScript, KodaServices } from './types';
export { useResource, type Resource } from './use-resource';
export { coreClient } from './transport';
export { useCoreInfo, type CoreInfoState } from './use-core-info';

// The data layer of L30 (§3): the only way new code reaches the Core.
export {
  BANNER_DELAY_MS,
  DataLayerProvider,
  SAVED_MS,
  newCommandKey,
  prefetch,
  runCommand,
  seedCache,
  useCommand,
  useConnection,
  useDataLayer,
  usePagedQuery,
  useQuery,
  useReconnectingBanner,
  useStream,
  type CommandUiState,
  type PagedQueryResult,
  type QueryResult,
  type UseQueryOptions,
} from './data/hooks';
export type { CacheView, CommandState, OptimisticPatch, RunCommandOptions } from './data/commands';
export type { ConnectionState, ConnectionView } from './data/connection';
export type { QueryStatus } from './data/entry';
export { DATA_LAYER_KEYS, setCommandFeedback, type CommandFeedback } from './data/feedback';
export { getDataLayer } from './data/runtime';
export type { FrameHandler, StreamFrame } from './data/streams';
export type { CommandPath, InputOf, OutputOf, QueryPath, StreamPath } from './procedures';
export { KODA_TARGET, type KodaTarget } from './target';
export { isLegacyUnavailable, legacyServices } from './legacy/adapters';
export {
  importLegacySettings,
  LEGACY_KEYS,
  type LegacyImportOutcome,
} from './legacy/local-storage';
export { coreEntityId, legacyEntityId, legacyRoute } from './legacy/fixture-ids';
// The fuzzy scorer the Core ranks `search.query` with (L25 §5.1, §9), so local results agree.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Zod-free contract module written for the renderer (see its header); not yet in the eslint.config.js value-import allow-list (requested from the coordinator).
export {
  fuzzyMatch,
  splitByRanges,
  wordPrefixMatch,
  type MatchRange,
  type TextSegment,
} from '@koda/contracts/lib/fuzzy';
export { migrateSidebarV1, type SidebarV1, type SidebarV2 } from './legacy/sidebar-v1';
export { readQuery } from './data/read';
export { defaultSidebarLayout } from './sidebar-layout';
export { errorCode, isValidationError } from './errors';
// Contract shapes the agents screens pass to commands (type-only: nothing enters the bundle).
export type {
  Agent as CoreAgent,
  AgentDraft as CoreAgentDraft,
  AgentTemplate as CoreTemplate,
} from '@koda/contracts/entities/agent';
// Agents, conversations and the profile as the screens' views (L30 §5.3, §5.9 rows 7, 8, 10).
export {
  agentQueryInput,
  loadAgentView,
  loadAgentViews,
  useAgentView,
  useAgentViews,
} from './agents';
export {
  agentPatch,
  coreProviderId,
  toAgentView,
  toCoreForm,
  toTemplateView,
  type AgentView,
  type FormLike,
  type Translate,
} from './views/agents';
export {
  AGENT_EXTRAS_SERVED,
  agentExtras,
  resetAgentExtras,
  setAgentExtras,
  useAgentExtrasStore,
  type AgentExtras,
} from './views/agent-extras';
export {
  CONVERSATIONS_INPUT,
  loadConversationView,
  loadConversationViews,
  toConversationView,
  useConversationViews,
} from './conversations';
export { loadProfile, useProfile } from './profile';

/**
 * The legacy read methods. Features import this, never src/mocks directly. It stays the fixture
 * set on every target until R2 moves each store to `useQuery` (L30 §5.3, §5.9); `legacyServices`
 * is the per-target replacement.
 */
export const services: KodaServices = mockServices;
