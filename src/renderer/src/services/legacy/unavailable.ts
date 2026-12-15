import type { Resource } from '../use-resource';
import { isLegacyUnavailable } from './adapters';

/**
 * True when any of the resources is a legacy read the Core does not serve yet (L30 §5.3). The
 * desktop and the PWA serve no fixture, so a screen still on `services.*` shows "Coming soon"
 * (the `ComingSoon` primitive) instead of a spinner that never ends or an error.
 */
export function isUnavailable(...resources: Array<Resource<unknown> | undefined>): boolean {
  return resources.some(
    (resource) => resource?.status === 'error' && isLegacyUnavailable(resource.error),
  );
}
