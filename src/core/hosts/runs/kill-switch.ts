import type { CoreSession, HostHello } from '../link/ports';
import type { createBackground } from './link';
import type { HostRunsDeps } from './ports';

/**
 * The kill switch of this desktop on its hosts (L24b §5.26). A host without a link is owed the
 * state, and hears of it before anything else. A link that is frozen has no kill switch: there
 * every run of the namespace is stopped.
 */
export function createHostKillSwitch(
  { db, cores, sync, logger, killEngaged }: HostRunsDeps,
  background: ReturnType<typeof createBackground>,
) {
  const hosts = db.conn.prepare("select id from hosts where mode = 'remote-core'").pluck();
  const turns = new Map<string, Promise<void>>();

  /** Reads the state when its turn comes, so the last thing that a host hears is what counts. */
  async function tell(session: CoreSession, there?: boolean): Promise<void> {
    const { hostId } = session;
    const engaged = killEngaged();
    const sent = sync.get(hostId).kill_switch_sent;
    // What a host says of itself only makes this desktop say it again.
    if (engaged ? sent === 'engaged' && there !== false : sent !== 'engaged' && there !== true)
      return;
    await session.call.hostlink.killSwitch({ engaged });
    db.write((tx) => sync.set(tx, hostId, { kill_switch_sent: engaged ? 'engaged' : 'off' }));
  }
  function inTurn(session: CoreSession, there?: boolean): Promise<void> {
    const mine = (turns.get(session.hostId) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => tell(session, there));
    turns.set(session.hostId, mine);
    return mine;
  }

  /** The state of the switch stays owed. After an update the host gets it like every other one. */
  function frozen(hostId: string): void {
    const session = cores.frozen(hostId);
    if (!session || !killEngaged()) return;
    session.call.system.v1.stopRuns({}).catch((error: unknown) => {
      logger.warn('the runs of a frozen host were not stopped', { hostId, error });
    });
  }

  return {
    /** Reconnect step 2, before every other call. */
    reconnect: (session: CoreSession, { killSwitch }: HostHello) => inTurn(session, killSwitch),
    /** The host refused a run for a switch that is off. */
    again: (session: CoreSession) => inTurn(session, true),
    changed(): void {
      for (const hostId of hosts.all() as string[]) {
        background(hostId, (session) => inTurn(session));
        frozen(hostId);
      }
    },
    frozen,
  };
}
export type HostKillSwitch = ReturnType<typeof createHostKillSwitch>;
