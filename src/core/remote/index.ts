/** Remote access: the encrypted way in for the devices of the user (L24). */
export type {
  CallApprovals,
  DeviceCalls,
  DeviceParticipant,
  DeviceRecord,
  DeviceRegistry,
  PushTransport,
  RelayFront,
  RelayState,
  RemoteChannel,
  RemoteDevices,
  RemoteLink,
  RemotePush,
  RemoteRpc,
  RemoteSecretName,
  RemoteSecrets,
  RemoteShell,
  RestoreSeal,
  RpcSocket,
  TailnetFront,
} from './ports';
export { registrationChallenge } from './credentials';
export { restoreSeal } from './restore';
export { remoteApi } from './rpc';
export { createRemote, type Remote, type RemoteDeps } from './service';
export { createTailnet } from './tailscale';
export type { DeviceCallsArea } from './device-calls';
export type { CardDeps } from './call-card';
export { SETTING_KEYS, type RemoteSettings, type RemoteValues } from './settings';
