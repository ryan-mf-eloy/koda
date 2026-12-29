import * as z from 'zod';
import { ComputerSessionIdSchema } from '@koda/contracts/entities/computer';
import { idSchema } from '@koda/contracts/schemas/ids';
import type { DesktopHost } from '../ports';
import type { LiveSession } from './live-session';
import type { DesktopPlatform } from './ports';

const Approvals = z.array(idSchema('apr'));
/** The panel shows the first ones. The rest is in the chat and in the inbox. */
const MAX_SHOWN = 32;

/** A way to the screen exists: one of the system, or `uinput` when the person chose it (§5.4). */
export function canUseScreen(platform: Pick<DesktopPlatform, 'support' | 'backend'>): boolean {
  const support = platform.support();
  if (support === 'wayland-no-portal') return platform.backend() === 'uinput';
  return support !== 'unavailable';
}

/** The windows of Koda over a desktop session: the sign and the questions (L23 §5.7). */
export interface ScreenWindows {
  showSign(live: LiveSession, agentName: string): Promise<unknown>;
  /** The open questions, or no panel. */
  questions(live: LiveSession): Promise<unknown>;
  hide(live: LiveSession): Promise<unknown>;
}

export function screenWindows(host: DesktopHost): ScreenWindows {
  const sessionId = ({ id }: LiveSession) => ComputerSessionIdSchema.parse(id);
  return {
    showSign: (live, agentName) =>
      host.call('computer.indicator.show', {
        sessionId: sessionId(live),
        displayId: live.row.display_id ?? '',
        agentName,
        actionKey: null,
      }),
    async questions(live) {
      const displayId = live.row.display_id;
      const approvalIds = Approvals.parse([...live.approvals].slice(0, MAX_SHOWN));
      return approvalIds.length > 0 && displayId !== null
        ? host.call('computer.approvalPanel.show', {
            sessionId: sessionId(live),
            displayId,
            approvalIds,
          })
        : host.call('computer.approvalPanel.hide', { sessionId: sessionId(live) });
    },
    hide: (live) =>
      Promise.all([
        host.call('computer.indicator.hide', { sessionId: sessionId(live) }),
        host.call('computer.approvalPanel.hide', { sessionId: sessionId(live) }),
      ]),
  };
}
