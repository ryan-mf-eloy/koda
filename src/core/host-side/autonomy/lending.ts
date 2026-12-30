import * as z from 'zod';
import { CredentialRefSchema } from '@koda/contracts/link/shared';
import { asKodaError } from '../../kernel';
import type { AutonomyDeps } from './ports';

/**
 * The credentials of a run that this host started (L24b §5.33.3). They come from the vault and only
 * for the automation that the entry names. Until every one is here, the run waits as it does for a
 * desktop that has not lent them yet.
 */

const Refs = z.array(z.object({ ref: CredentialRefSchema }));
const WAITING = `select l.run_id as runId, i.automation_id as automationId,
    json_extract(l.bundle_json, '$.credentialRefs') as refs
  from link_runs l join runs r on r.id = l.run_id join link_installs i on i.install_id = l.install_id
  where l.kind = 'autonomous' and r.status not in ('completed', 'failed', 'cancelled')`;
interface Row {
  runId: string;
  automationId: string;
  refs: string;
}

export function createLending(
  deps: Pick<AutonomyDeps, 'db' | 'vault' | 'held' | 'refresh' | 'logger'>,
) {
  const { db, vault, held, logger } = deps;
  const waiting = db.conn.prepare<[], Row>(WAITING);
  /** One question for each grant, however many runs want it: a refresh token works once. */
  const asking = new Map<string, Promise<boolean>>();

  function renew(ref: string): Promise<boolean> {
    const under = asking.get(ref);
    if (under) return under;
    const grant = vault.grant(ref);
    if (!grant) return Promise.resolve(false);
    const work = deps
      .refresh(grant)
      .then((next) => {
        vault.refreshed(ref, next);
        return true;
      })
      .catch((error: unknown) => {
        logger.warn('a grant of this host could not be renewed', {
          grantId: grant.grantId,
          code: asKodaError(error).code,
        });
        return false;
      })
      .finally(() => asking.delete(ref));
    asking.set(ref, work);
    return work;
  }

  async function lend({ runId, automationId, refs }: Row): Promise<void> {
    const missing = () =>
      Refs.parse(JSON.parse(refs))
        .map(({ ref }) => ref)
        .filter((ref) => !held.has(runId, ref));
    if (missing().length === 0) return;
    const { values, stale } = vault.use({ runId, automationId, refs: missing() });
    if (values.length) held.lend(runId, values);
    const renewed = await Promise.all(stale.map(renew));
    const again = stale.filter((_, at) => renewed[at]);
    if (!again.length) return;
    const late = vault.use({ runId, automationId, refs: again });
    if (late.values.length) held.lend(runId, late.values);
  }

  const all = (only?: string) => {
    for (const row of waiting.all())
      if (only === undefined || row.runId === only)
        void lend(row).catch((error: unknown) =>
          logger.warn('a run of this host got no credentials', {
            runId: row.runId,
            code: asKodaError(error).code,
          }),
        );
  };
  return {
    lend: (runId: string) => all(runId),
    /** After entries arrived, and at a start: what was lent before is gone with the process. */
    retry: () => all(),
  };
}
export type Lending = ReturnType<typeof createLending>;
