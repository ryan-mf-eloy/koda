/** Machines that Koda reaches over SSH (L24b). `ports.ts` is what the rest of the Core uses. */
export type {
  ChannelClass,
  ExecOptions,
  HostChannel,
  HostCommand,
  HostConnections,
  HostDriver,
  HostEnd,
  HostEntry,
  HostFiles,
  HostFollow,
  HostHold,
  HostIdentity,
  HostJob,
  HostLink,
  HostStat,
  LinkStatus,
} from './ports';
export {
  createHostDrivers,
  type HostDrivers,
  type HostProcess,
  type HostWorkSource,
} from './drivers';
export { openPosixDriver, type PosixDriverDeps } from './posix/driver';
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
