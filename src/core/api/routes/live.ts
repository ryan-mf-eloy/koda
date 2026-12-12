import type { NeedsYouFacade } from '../../inbox';
import { notImplemented, type Implementer } from './shared';

export type { NeedsYouFacade };

/**
 * Package L (L10 live, L21 today, L22) and package A (L25 needs-you, Q5): `agents.live`,
 * `usage.today` and `status.*`. Frozen as `rpc.not_found` stubs; the packages add
 * their facades and `ModuleFacades` entries in `router.ts`. `agents.live` is merged into `agents`.
 */
export function liveRoutes(os: Implementer) {
  return {
    agents: { live: os.agents.live.handler(notImplemented('agents.live')) },
    usage: { today: os.usage.today.handler(notImplemented('usage.today')) },
    status: {
      snapshot: os.status.snapshot.handler(notImplemented('status.snapshot')),
      watch: os.status.watch.handler(notImplemented('status.watch')),
      setFocus: os.status.setFocus.handler(notImplemented('status.setFocus')),
      setVisibility: os.status.setVisibility.handler(notImplemented('status.setVisibility')),
    },
  };
}

// --- Package A (wave 2): `needsYou.*` (L25 §3.1, R106) ---
/** `needsYou.list` and `needsYou.count`, served by the inbox module's needs-you projection. */
export function needsYouRoutes(os: Implementer, needsYou: NeedsYouFacade | undefined) {
  return {
    list: os.needsYou.list.handler(
      needsYou ? ({ input }) => needsYou.list(input) : notImplemented('needsYou.list'),
    ),
    count: os.needsYou.count.handler(
      needsYou ? () => needsYou.count() : notImplemented('needsYou.count'),
    ),
  };
}
// --- end package A ---
