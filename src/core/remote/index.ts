/** Remote access: the encrypted way in for the devices of the user (L24). */
export type {
  DeviceParticipant,
  DeviceRecord,
  DeviceRegistry,
  RelayFront,
  RelayState,
  RemoteChannel,
  RemoteDevices,
  RemoteLink,
  RemoteRpc,
  RemoteSecretName,
  RemoteSecrets,
  RemoteShell,
  RestoreSeal,
  RpcSocket,
  TailnetFront,
} from './ports';
export { restoreSeal } from './restore';
export { remoteApi } from './rpc';
export { createRemote, type Remote, type RemoteDeps } from './service';
export { createTailnet } from './tailscale';
export { SETTING_KEYS, type RemoteSettings, type RemoteValues } from './settings';
