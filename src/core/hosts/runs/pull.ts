import { asKodaError, KodaError } from '../../kernel';
import { BadAnswer } from '../../link';
import { LINK_LIMITS } from '@koda/contracts/link/shared';
import { createKeyedMutex } from '../../storage';
import type { LedgerPull } from '../ledger';
import type { CoreSession } from '../link/ports';
import { page as retried } from '../link/steps';
import type { HostRunsDeps } from './ports';
import { mirrorRow } from './rows';
import type { Settling } from './settle';

/**
 * Reads the log of a host into its mirror (L24b §5.16). One page after the other and one reader for
 * each mirror: a page that does not follow the last one is refused as a whole.
 */
export function createPull(
  { db, mirrors, logger }: Pick<HostRunsDeps, 'db' | 'mirrors' | 'logger'>,
  { settling, ledger }: { settling: Settling; ledger: LedgerPull },
) {
  const turns = createKeyedMutex();

  function cut(sessionId: string, reason: Parameters<Settling['cut']>[2], detail?: string): void {
    logger.warn('the copy of a session was cut from its host', { sessionId, reason, detail });
    db.write((tx) => void settling.cut(tx, sessionId, reason));
  }

  /** One page. False when the mirror has all that the host had, or follows it no more. */
  async function step(session: CoreSession, sessionId: string): Promise<boolean> {
    const mirror = mirrorRow(db, sessionId);
    if (!mirror?.mirror_of || mirror.sync_state === 'detached') return false;
    const { last_seq: after, mirror_of: hostSessionId, host_id: hostId } = mirror;
    const { events: read, ack } = session.call.hostlink.sessions;
    let page;
    try {
      page = await retried(() => read({ hostSessionId, after, limit: LINK_LIMITS.eventsPage }));
    } catch (error) {
      const { code } = asKodaError(error);
      if (error instanceof BadAnswer) cut(sessionId, 'invalid_page');
      else if (code === 'session.not_found') cut(sessionId, 'session_unknown');
      else throw error;
      return false;
    }
    if (session.signal.aborted) throw new KodaError('host.offline');
    if (!page.events.length && !page.skipped.length) {
      if (page.lastSeq !== after || page.more) {
        cut(sessionId, 'invalid_page', `the log ends at ${page.lastSeq} and ${after} is here`);
        return false;
      }
      db.write((tx) => settling.synced(tx, sessionId, 'live'));
      return false;
    }
    await ledger.before(session, page.events);
    // The conversation was deleted while the page was on its way.
    if (!mirrorRow(db, sessionId)) return false;
    const { events, skipped } = page;
    const result = mirrors.apply({ sessionId, hostId, events, skipped });
    if (result.refused) {
      cut(sessionId, result.refused, result.detail);
      return false;
    }
    await ack({ hostSessionId, seq: result.lastSeq });
    if (page.more || result.lastSeq < page.lastSeq) return true;
    db.write((tx) => settling.synced(tx, sessionId, 'live'));
    return false;
  }

  return {
    toHead: (session: CoreSession, sessionId: string): Promise<void> =>
      turns.run(sessionId, async () => {
        while (await step(session, sessionId));
      }),
  };
}
export type Pull = ReturnType<typeof createPull>;
