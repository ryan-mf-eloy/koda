import * as z from 'zod';
import type { ChangeFeed, Db, SettingsRepository } from '../db';
import { KodaError } from '../kernel';
import type {
  AgentModelRefs,
  CatalogueLookup,
  DefaultsHooks,
  PriceLookup,
  ProviderNet,
  ProviderSettings,
  SecretInfo,
} from './ports';

/**
 * Named defaults for the ports whose owners land in parallel (breakdown §3: A catalogue, D
 * provider-net, C model-policy) and SQL adapters over tables of M1 modules that do not offer the
 * port yet (agents, secrets), in the manner of `agents/defaults.ts` `settingsOverDb`. Each is
 * honest: an unknown model is `inferred`, a missing network is `provider.unreachable`.
 */

const notComposed = () =>
  Promise.reject(new KodaError('provider.unreachable', { detail: 'provider-net not composed' }));

/** Before provider-net (D): every call fails `provider.unreachable`; discovery finds nothing. */
export const unavailableNet: ProviderNet = {
  probe: notComposed,
  listModels: notComposed,
  discoverLocal: () => Promise.resolve([]),
  pull: notComposed,
  openRouterKey: notComposed,
};

/** Before the catalogue (A): no slug is known, so every listed model is `inferred`. */
export const noCatalogue: CatalogueLookup = {
  lookup: () => null,
  onRefreshed: () => () => {},
};

/** Before price rules (A): every price is unknown. */
export const noPrices: PriceLookup = { current: () => null };

/** Before model-policy (C): defaults are not touched. */
export const noDefaultsHooks: DefaultsHooks = {
  onConnectionRemoved: () => {},
  onFirstConnected: () => {},
};

/** L26 `providers.testTimeoutSeconds` from the settings table (registry default 20). */
export function settingsOverRepo(settings: SettingsRepository): ProviderSettings {
  const Seconds = z.number().int().min(5).max(60);
  return {
    testTimeoutSeconds() {
      const parsed = Seconds.safeParse(settings.get('providers.testTimeoutSeconds'));
      return parsed.success ? parsed.data : 20;
    },
  };
}

/** The agents' references (L10 §2 columns), until the agents module offers `AgentModelRefs`. */
export function agentRefsOverDb(deps: {
  db: Db;
  feed: ChangeFeed;
  clock: { now(): number };
}): AgentModelRefs {
  const { db, feed, clock } = deps;
  const live = "state <> 'deleting'";
  const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');
  const select = (where: string, args: readonly string[]) =>
    db.conn
      .prepare(`select id, name from agents where ${live} and (${where}) order by sort_key, id`)
      .all(...args) as { id: string; name: string }[];
  return {
    pinsOfCredential: (credentialId) => select('credential_id = ?', [credentialId]),
    usersOfConnection(connectionId, credentialIds) {
      const pins = credentialIds.length
        ? ` or credential_id in (${placeholders(credentialIds.length)})`
        : '';
      return select(`provider_id = ? or fallback_provider_id = ?${pins}`, [
        connectionId,
        connectionId,
        ...credentialIds,
      ]);
    },
    unpinCredentials(tx, credentialIds) {
      if (credentialIds.length === 0) return [];
      const ids = tx.conn
        .prepare(
          `select id from agents where credential_id in (${placeholders(credentialIds.length)})
            order by sort_key, id`,
        )
        .pluck()
        .all(...credentialIds) as string[];
      if (ids.length === 0) return [];
      const unpin = tx.conn.prepare(
        'update agents set credential_id = null, rev = rev + 1, updated_at = ? where id = ?',
      );
      for (const id of ids) unpin.run(clock.now(), id);
      feed.append(
        tx,
        ids.map((id) => ({ topic: 'agents', entityId: id, op: 'upsert' as const })),
      );
      return ids;
    },
  };
}

/** Hints and health of vault secrets (metadata only), until secrets offers a `SecretInfo` port. */
export function secretInfoOverDb(deps: {
  db: Db;
  vaultUnlocked(): boolean;
  onUnlocked(fn: () => void): () => void;
}): SecretInfo {
  const hint = deps.db.conn.prepare('select hint from secrets where id = ?').pluck();
  const status = deps.db.conn.prepare('select status from secrets where id = ?').pluck();
  return {
    hint: (secretId) => (hint.get(secretId) as string | null | undefined) ?? null,
    health(secretId) {
      // An `unreadable` or `orphaned` value cannot be sent either: shown as `secret.not_found`.
      if (status.get(secretId) !== 'ok') return 'missing';
      return deps.vaultUnlocked() ? 'ok' : 'locked';
    },
    onUnlocked: deps.onUnlocked,
  };
}
