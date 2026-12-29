import type Database from 'better-sqlite3';
import type { SecretRef } from '@koda/contracts/entities/vault';
import type { DeviceScope } from '@koda/contracts/procedure-meta';
import type { Principal } from '@koda/contracts/principal';
import type { DevicePlatform } from '@koda/contracts/views/remote';
import type { WriteTx } from '../db';

/**
 * Remote access (L24): what this module offers to the others and what it needs from them.
 *
 * Order of trust: a `RemoteLink` is a stranger, a `RemoteChannel` is a peer that proved a key, and
 * only its `principal` says what it may do.
 */

// --- Offered -------------------------------------------------------------------------------------

/**
 * One connection that carries whole messages, before anybody proved anything. The listener makes one
 * for each WebSocket, and the relay client (A3) one for each stream of a device. The same handshake
 * and the same limits run over both.
 */
export interface RemoteLink {
  /** L24 §5.7. `null` when no real source is known; then nothing is counted for it. */
  readonly source: string | null;
  /** The origin that the device stands on. It is part of the handshake. */
  readonly origin: string;
  /** When the connection began. A stranger has five seconds from here. */
  readonly openedAt: number;
  send(message: Uint8Array): void;
  /** Bytes that `send` took and the network did not. */
  readonly bufferedAmount: number;
  /** Ends the connection. A peer that does not answer the close is cut off soon after. */
  close(code: number, reason?: string): void;
  onMessage(listener: (message: Uint8Array) => void): void;
  /** Once, whoever closed it. */
  onClose(listener: () => void): void;
  /** The peer is a device of the user, or the phone that claimed the pairing (`stream-verified`). */
  verified?(): void;
}

/** A connection whose peer proved its key. All of it is encrypted, whatever the reach is. */
export interface RemoteChannel {
  readonly id: string;
  readonly principal: Principal;
  readonly source: string | null;
  readonly openedAt: number;
  /** `device:<id>` only. */
  readonly deviceId: string | null;
  /** No further message goes in or out after this returns. */
  close(code: number, reason?: string): void;
}

export interface DeviceRecord {
  readonly id: string;
  readonly name: string;
  readonly platform: DevicePlatform;
  readonly origin: string;
  readonly scopes: readonly DeviceScope[];
  readonly state: 'active' | 'expired' | 'revoked';
  readonly notifications: boolean;
  readonly confirmOnDevice: boolean;
  readonly webauthnRegistered: boolean;
  readonly hostId: string | null;
  readonly pairedAt: number;
  readonly lastSeenAt: number | null;
  readonly lastSource: string | null;
  readonly expiresAt: number;
}

export interface DeviceRegistry {
  /** Every state is told, so that the caller can say why it refuses. */
  byKey(publicKey: Uint8Array): DeviceRecord | undefined;
  get(id: string): DeviceRecord | undefined;
  /** Empty for everybody who is not an active device now. The access check asks at each call. */
  scopesOf(principal: Principal): readonly DeviceScope[];
}

/** L02 §4.4 step 7 and L24 §5.13. */
export interface RemoteDevices {
  /** Revokes every device and closes its connections. For the wipe of all data. */
  revokeAll(): { revoked: number };
}

/** Works on closed databases, so it needs no running Core. */
export interface RestoreSeal {
  /**
   * Inside the transaction that seals `next`. `current` is null when it cannot be read: then every
   * device of the backup is revoked.
   */
  sealRestore(
    current: Database.Database | null,
    next: Database.Database,
    deps: { now: number; eventId(): string },
  ): { revoked: number };
  /** How many devices `sealRestore` would revoke. Writes nothing. For the native confirmation. */
  countRestore(current: Database.Database | null, next: Database.Database): number;
}

/**
 * What the owners of a device's other belongings do with it: push subscriptions and biometric
 * credentials (A2), rooms on hosts (C4).
 */
export interface DeviceParticipant {
  /** The desktop approved. What the phone registered on the pairing becomes the device's. */
  paired?(tx: WriteTx, pairingId: string, deviceId: string): void;
  revoked?(tx: WriteTx, deviceId: string): void;
  /** The connections are closed by now. Ends what lives in memory: input grants, verification. */
  ended?(deviceId: string, reason: 'revoked' | 'expired'): void;
}

// --- Needed --------------------------------------------------------------------------------------

export type RemoteSecretName = 'core_static_key' | 'tls_key';

/** The keys of the Core, each in the vault under its own name (L24 §2.5). */
export interface RemoteSecrets {
  unlocked(): boolean;
  onUnlocked(listener: () => void): () => void;
  /** Undefined when it was never made. Throws while the vault is locked. */
  read(name: RemoteSecretName): string | undefined;
  /** Replaces the old value. */
  write(name: RemoteSecretName, value: string): Promise<SecretRef>;
}

/** The part of a `ws` socket that the RPC server uses. */
export interface RpcSocket {
  send(data: string | Uint8Array): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close', listener: () => void): void;
  once(type: 'close', listener: () => void): void;
}
/** Hands a channel to the API: calls come out of it, answers go into it. */
export interface RemoteRpc {
  attach(socket: RpcSocket, client: { clientId: string; principal: Principal }): void;
}

/** The files of the PWA (L30). A path that is not one of them is `404`. */
export interface RemoteShell {
  file(path: string): { bytes: Uint8Array; type: string } | undefined;
}

/** `tailscale serve` (L24 §5.1). `up` fails with `remote.tailscale_unavailable`. */
export interface TailnetFront {
  /** Maps the tailnet name to the loopback port and gives its origin. */
  up(port: number): Promise<string>;
  /** Removes only what `up` added. */
  down(): Promise<void>;
}

export type RelayState = 'attached' | 'connecting' | 'error';
/** The relay client (A3). It gives each stream of a device to `accept`. */
export interface RelayFront {
  start(options: {
    url: string;
    accept(link: RemoteLink): void;
    /** The client keeps trying on its own after an error. */
    changed(state: RelayState): void;
  }): Promise<{ origin: string }>;
  stop(): Promise<void>;
}
