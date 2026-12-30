import { StatusDot } from '@/design-system/primitives';
import type { HostView } from '@/services';
import { hostState, hostTone, isMoving } from '../lib/state';

/** The dot of a host. It is decoration: the state is always said in words next to it. */
export function HostDot({ host }: { host: Pick<HostView, 'kind' | 'linkState' | 'status'> }) {
  const state = hostState(host);
  return <StatusDot tone={hostTone(state)} pulse={isMoving(state)} />;
}
