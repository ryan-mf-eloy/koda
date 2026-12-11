import type {
  ContractRouterClient,
  InferContractRouterInputs,
  InferContractRouterOutputs,
} from '@orpc/contract';
import type * as z from 'zod';
import { agentsContract, onboardingTeamContract } from './agents';
import { conversationsContract } from './conversations';
import { providersContract } from './providers';
import * as feed from './feed';
import { searchContract } from './search';
import { settingsContract } from './settings';
import { storageContract } from './storage';
import * as system from './system';
import { vaultContract } from './vault';

/**
 * The Koda RPC contract (L00 §4.3, L01 §3.3): every M1 and M2 procedure at its final path. Contract-first:
 * the Core implements it (`core/api/router.ts`), clients get their types from it. Renderer code
 * imports **types only** from this folder, so Zod never reaches the renderer bundle.
 *
 * Namespaces two modules share are merged here: `app` (L26 + L02's `app.storageStats`) and
 * `onboarding` (L26 status/complete + L10 starter team). `rpc/meta.ts` holds the metadata of
 * exactly these paths (`rpc/contract.test.ts`).
 */
export const contract = {
  system: {
    ping: system.ping,
    info: system.info,
    hello: system.hello,
    boot: system.boot,
    health: system.health,
    activity: system.activity,
    leaveSafeMode: system.leaveSafeMode,
    v1: system.v1,
  },
  feed: { changes: feed.changes },
  streams: { cancel: feed.cancel, ack: feed.ack },
  ...vaultContract,
  agents: agentsContract,
  onboarding: { ...settingsContract.onboarding, ...onboardingTeamContract },
  ...conversationsContract,
  settings: settingsContract.settings,
  profile: settingsContract.profile,
  app: { ...settingsContract.app, ...storageContract.app },
  ...searchContract,
  storage: storageContract.storage,
  jobs: storageContract.jobs,
  providers: providersContract,
};

export type KodaContract = typeof contract;

/** The typed client every transport produces. */
export type KodaClient = ContractRouterClient<KodaContract>;
/** Input and output types of every procedure, by namespace (`KodaInputs['agents']['create']`). */
export type KodaInputs = InferContractRouterInputs<KodaContract>;
export type KodaOutputs = InferContractRouterOutputs<KodaContract>;

export type SystemInfo = z.infer<typeof system.SystemInfoSchema>;
export type Hello = z.infer<typeof system.HelloSchema>;
export type Boot = z.infer<typeof system.BootSchema>;
export type Health = z.infer<typeof system.HealthSchema>;
export type ChangeFeedItem = z.infer<typeof feed.ChangeFeedItemSchema>;
export type ChangeOp = z.infer<typeof feed.ChangeOpSchema>;
export type FeedFrame = z.infer<typeof feed.FeedFrameSchema>;

export { ChangeFeedItemSchema, FeedFrameSchema } from './feed';
export { BootSchema, HelloSchema, SystemInfoSchema } from './system';
export { capabilities, meta, procedureMeta, type ProcedurePath } from './meta';
