import * as z from 'zod';
import type { IntegrationAccountDeps as Deps } from './ports';
import { load, type Account } from './views';
import { stored } from './credentials';
import type { AccountLifetime } from './lifetime';
import { isKodaError } from '../../kernel';

export async function refreshDevices(
  d: Deps,
  lifetime: AccountLifetime,
  check: (row: Account, actor: 'system') => Promise<void>,
) {
  const ids = z.array(z.string()).parse(
    d.db.conn
      .prepare(
        `SELECT a.id FROM integration_accounts a
 JOIN mcp_oauth_grants g ON g.id=a.grant_id
 WHERE a.integration_id='gitlab' AND a.auth_method='device' AND a.status='connected'
 AND g.status='valid' AND g.refresh_token_ref IS NOT NULL
 AND (g.expires_at-g.updated_at)*4 <= (?-g.updated_at)*5`,
      )
      .pluck()
      .all(d.clock.now()),
  );
  for (const id of ids) {
    if (lifetime.blocked(id)) continue;
    const row = load(d.db, id);
    const signal = lifetime.signal(id);
    const { entry, target } = stored(d, row);
    const binding = { entry, owner: { accountId: id }, resource: target.resource };
    try {
      const headers = await d.auth.headers(binding, signal);
      // The standard header path may already have rotated a nearly expired token.
      if (load(d.db, id).grant_id === row.grant_id) await d.auth.refresh(binding, headers, signal);
    } catch (error) {
      if (signal.aborted) continue;
      if (!isKodaError(error) || error.code !== 'mcp.auth_required') throw error;
    }
    if (!signal.aborted) await check(load(d.db, id), 'system');
  }
}
