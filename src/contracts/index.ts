/**
 * The contract between the Koda Core and every client (renderer, remote, other Cores).
 * Imports nothing outside this folder. See docs/spec/logic/L00-overview.md.
 *
 * This barrel carries **types only**. Runtime values live in their own files: zod-free ones
 * (`errors`, `ids`, `meta`, `version`, `desktop-ipc`) may be imported by any process; Zod-backed
 * ones (`rpc`, `schemas`, `host-bridge`) only by the Core, main and tests.
 */
export type * from './views';
export type * from './ids';
export type * from './principal';
export type * from './errors';
export type * from './meta';
export type * from './desktop-ipc';
export type {
  ChangeFeedItem,
  ChangeOp,
  FeedFrame,
  Hello,
  KodaClient,
  KodaContract,
  SystemInfo,
} from './rpc';
