import type { BRIDGE_LIMITS as BridgeLimits } from '@koda/contracts/entities/chat-bridge';
import type {
  MESSAGE_MATCH_MAX as MessageMatchMax,
  SEARCH_HOME_MAX as SearchHomeMax,
} from '@koda/contracts/entities/search';
import type {
  CHANNEL_LIMITS as ChannelLimits,
  WORKER_LIMITS as WorkerLimits,
} from '@koda/contracts/entities/workers';
import type { WORKERS_PAGE_MAX as WorkersPageMax } from '@koda/contracts/rpc/channels';

/**
 * Limits of the contract that a screen or the mock Core needs. The modules that hold them bring
 * Zod, which stays out of the bundle. Each type is the literal of the contract, so another value
 * there does not compile here.
 */

export const CHANNEL_LIMITS: typeof ChannelLimits = { titleMax: 80, members: 12 };

export const WORKER_LIMITS: typeof WorkerLimits = {
  nameMax: 60,
  summaryMax: 600,
  continueTextMax: 4_000,
  instructionMax: 8_000,
  replyMax: 8_000,
};

export const WORKERS_PAGE_MAX: typeof WorkersPageMax = 100;

export const BRIDGE_LIMITS: typeof BridgeLimits = {
  pairings: 20,
  labelMax: 80,
  hourly: { min: 1, max: 300, default: 30 },
  queue: { min: 1, max: 20, default: 5 },
};

export const MESSAGE_MATCH_MAX: typeof MessageMatchMax = 100;
export const SEARCH_HOME_MAX: typeof SearchHomeMax = 4;
