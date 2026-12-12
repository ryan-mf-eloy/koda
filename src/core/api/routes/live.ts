import type {
  AgentLiveItem,
  StatusSnapshotEntity,
  StatusWatchItem,
} from '@koda/contracts/entities/status';
import type { TodayUsage } from '@koda/contracts/entities/usage';
import type { Principal } from '@koda/contracts/principal';
import { notImplemented, type Implementer } from './shared';

interface Focus {
  conversationId?: string | undefined;
  worktreeId?: string | undefined;
}

/**
 * Package L (L10 §3.3 live facts, L21 §5.9.9 today, L22 status): `agents.live`, `usage.today` and
 * `status.*`, served by `core/agents/live`, `core/usage/today` and `core/status` through this
 * facade. Without it (a router built for a test) they stay `rpc.not_found` stubs. Package A's
 * `needsYou.*` is still a stub here.
 */
export interface LiveFacade {
  agentsLive(signal: AbortSignal): AsyncGenerator<AgentLiveItem>;
  usageToday(): TodayUsage;
  statusSnapshot(principal: Principal): StatusSnapshotEntity;
  statusWatch(options: {
    clientId: string;
    principal: Principal;
    focus?: Focus | undefined;
    visible: boolean;
    focused: boolean;
    signal: AbortSignal;
  }): AsyncGenerator<StatusWatchItem>;
  statusSetFocus(clientId: string, focus: Focus): void;
  statusSetVisibility(
    clientId: string,
    principal: Principal,
    state: { visible: boolean; focused: boolean; detail?: 'memory' | null | undefined },
  ): void;
  /** The change feed's head, the `changeSeq` of a command that writes nothing durable. */
  head(): number;
}

const never = new AbortController().signal;

export function liveRoutes(os: Implementer, live?: LiveFacade) {
  const needsYou = {
    list: os.needsYou.list.handler(notImplemented('needsYou.list')),
    count: os.needsYou.count.handler(notImplemented('needsYou.count')),
  };
  if (!live) {
    return {
      agents: { live: os.agents.live.handler(notImplemented('agents.live')) },
      usage: { today: os.usage.today.handler(notImplemented('usage.today')) },
      status: {
        snapshot: os.status.snapshot.handler(notImplemented('status.snapshot')),
        watch: os.status.watch.handler(notImplemented('status.watch')),
        setFocus: os.status.setFocus.handler(notImplemented('status.setFocus')),
        setVisibility: os.status.setVisibility.handler(notImplemented('status.setVisibility')),
      },
      needsYou,
    };
  }
  const ok = () => ({ value: { ok: true as const }, changeSeq: live.head() });
  return {
    agents: {
      live: os.agents.live.handler(({ signal, context }) =>
        live.agentsLive(context.stream?.signal ?? signal ?? never),
      ),
    },
    usage: { today: os.usage.today.handler(() => live.usageToday()) },
    status: {
      snapshot: os.status.snapshot.handler(({ context }) => live.statusSnapshot(context.principal)),
      watch: os.status.watch.handler(({ input, signal, context }) =>
        live.statusWatch({
          clientId: input.clientId,
          principal: context.principal,
          focus: input.focus,
          visible: input.visible,
          focused: input.focused,
          signal: context.stream?.signal ?? signal ?? never,
        }),
      ),
      setFocus: os.status.setFocus.handler(({ input }) => {
        live.statusSetFocus(input.clientId, {
          conversationId: input.conversationId,
          worktreeId: input.worktreeId,
        });
        return ok();
      }),
      setVisibility: os.status.setVisibility.handler(({ input, context }) => {
        live.statusSetVisibility(input.clientId, context.principal, {
          visible: input.visible,
          focused: input.focused,
          detail: input.detail,
        });
        return ok();
      }),
    },
    needsYou,
  };
}
