import * as z from 'zod';
import { SecretRefSchema } from '@koda/contracts/entities/vault';
import { account, check, connected, unsupported } from './account';
import type { HostAccount, IntegrationHostDeps } from './ports';
import { destination, transferable } from './transfer';

/**
 * What of an account may go to a host with a run (L16 §5.11). A token that ends within two hours
 * goes. One without an end goes only with "Allow on hosts". A refresh token, a client secret and
 * the login of a program never do. It is decided when the run is sent, and again for each value.
 */

const Details = z.object({
  method_index: z.int(),
  fields: z.string().transform((text, ctx) => {
    const parsed = z.record(z.string(), SecretRefSchema).safeParse(JSON.parse(text));
    if (parsed.success) return parsed.data;
    ctx.addIssue('fields');
    return z.NEVER;
  }),
});
const ID = /^acc_([0-9A-HJKMNP-TV-Z]{26})$/;

export function lending(deps: IntegrationHostDeps) {
  const details = deps.db.conn.prepare(
    `select method_index, fields_json as fields from integration_connection_details
      where account_id = ?`,
  );

  function read(integrationId: string, accountId: string) {
    const row = account(deps, { id: integrationId, accountId });
    // An account of a program or of the browser has no values of its own.
    const found = Details.optional().parse(details.get(accountId));
    return { row, method: found?.method_index ?? 0, fields: found?.fields ?? {} };
  }

  /** An access token has no secret of its own here: its reference is made from the account. */
  function credentials(accountId: string, granted: boolean, fields: Record<string, string>) {
    const [, ulid] = ID.exec(accountId) ?? [];
    if (granted) return ulid ? [{ field: 'token', ref: `secret://sec_${ulid}` }] : [];
    return Object.entries(fields).map(([field, ref]) => ({ field, ref }));
  }

  return {
    /** Undefined for an account that does not work now. */
    describe(integrationId: string, accountId: string): HostAccount | undefined {
      const { row, method, fields } = read(integrationId, accountId);
      if (row.status !== 'connected') return undefined;
      const { oauthExpiry: ends } = row;
      const now = deps.clock.now();
      const fresh = ends !== null && ends <= now ? { ...row, oauthExpiry: now + 1 } : row;
      const goes =
        ID.test(accountId) &&
        // One that is over is replaced here before its value goes.
        transferable({ ...fresh, expires_at: fresh.oauthExpiry ?? row.expires_at }, now) &&
        (row.grant_id === null || (!!row.resource && destination(row) === row.resource));
      return {
        ...{ method, label: row.name, externalId: row.external_id },
        ...(row.base_url === null ? {} : { baseUrl: row.base_url }),
        ...(row.region === null ? {} : { region: row.region }),
        credentials: goes ? credentials(accountId, row.grant_id !== null, fields) : [],
      };
    },
    async values(
      integrationId: string,
      accountId: string,
      signal: AbortSignal,
    ): Promise<{ ref: string; value: string; expiresAt?: number }[]> {
      const { row, fields } = read(integrationId, accountId);
      connected(row);
      const context = await deps.context(accountId, signal);
      check(signal);
      // It may be a new token with another end, or the person took the consent back meanwhile.
      const { row: latest } = read(integrationId, accountId);
      connected(latest);
      if (latest.grant_id !== row.grant_id || !transferable(latest, deps.clock.now()))
        unsupported();
      const { oauthExpiry: expiresAt } = latest;
      const ends = expiresAt === null ? {} : { expiresAt };
      return credentials(accountId, row.grant_id !== null, fields).map(({ field, ref }) => {
        const value = row.grant_id === null ? context.fields?.[field] : context.token;
        if (value === undefined) unsupported();
        return { ref, value, ...ends };
      });
    },
  };
}
