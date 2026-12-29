/** Machines that Koda reaches over SSH (L24b). `ports.ts` is what the rest of the Core uses. */
export type {
  ChannelClass,
  ExecOptions,
  HostChannel,
  HostHold,
  HostLink,
  LinkStatus,
} from './ports';
export { openHostBuilds, type HostBuilds } from './install';
export { probeHost } from './probe';
export {
  createHostRegistry,
  createHostRows,
  createLinkRecords,
  removeOverLink,
  type Caller,
  type HostRegistry,
  type HostWork,
  type RegistryDeps,
} from './registry';
export { createAttempts, createConnections, systemDialer, type ConnectionManager } from './ssh';
