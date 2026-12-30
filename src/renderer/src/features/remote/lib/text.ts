import type { DeviceView, RemoteStatus } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';

/** `remote.status` names its error with the `errors.` of a message key. */
export const remoteErrorText = (error: NonNullable<RemoteStatus['error']>) =>
  translateMessage({ ...error, key: error.key.replace(/^errors\./, '') });

export type DeviceScope = DeviceView['scopes'][number];
export const SCOPES: readonly DeviceScope[] = ['read', 'chat', 'approve', 'manage', 'observe'];
/** What a new device gets when nobody changes it (L24 §9). */
export const FIRST_SCOPES: readonly DeviceScope[] = ['read', 'chat'];
/** All that a device can do at a host (L24b §5.18.1). */
export const HOST_SCOPES: readonly DeviceScope[] = ['read', 'approve'];

export const LIFETIMES = [1, 7, 30, 90, 365] as const;
/** The usual choices with the one that is stored. */
export const lifetimes = (stored: number) =>
  [...new Set<number>([...LIFETIMES, stored])].sort((a, b) => a - b);
