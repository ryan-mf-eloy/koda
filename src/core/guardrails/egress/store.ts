import type { EgressHost } from '@koda/contracts/entities/guardrails';
import type { Principal } from '@koda/contracts/principal';
import type { CommandResult, WriteTx } from '../../db';
import { KodaError, toIso } from '../../kernel';
import type { CompiledRule } from '../decide/types';
import { canonicalBytes, EGRESS_COLUMNS, egressKey } from '../rules/covered';
import { decodeCursor, pageOf } from '../store/cursor';
import { guardrailsChange, type StoreContext } from '../store/context';

/**
 * `egress_hosts` (L09 §5.11): the user's lists (the defaults are seeded by the migration) and the
 * allowed set the sandbox proxy reads. Hostnames only; at most 500 user entries. Tainted or
 * unattended runs get only `fetch-only` hosts; `host` allow rules count as `write-capable`.
 */

export const MAX_USER_HOSTS = 500;
const PAGE = 500;
const HOST =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

type Scope = EgressHost['scope'];
type Class = EgressHost['class'];

interface HostRow {
  id: number;
  host: string;
  class: Class;
  scope: Scope;
  scope_id: string | null;
  source: 'default' | 'user';
  created_at: number;
  mac: string;
}

const view = (row: HostRow): EgressHost => ({
  host: row.host,
  class: row.class,
  scope: row.scope,
  scopeId: row.scope_id,
  source: row.source,
  createdAt: toIso(row.created_at),
});

export interface EgressInput {
  host: string;
  class: Class;
  scope: Scope;
  scopeId?: string | undefined;
}

export function normaliseHost(input: EgressInput): { host: string; scopeId: string | null } {
  const host = input.host.trim().toLowerCase().replace(/\.$/, '');
  if (!HOST.test(host) || /^[0-9.]+$/.test(host)) throw new KodaError('egress.invalid_host');
  const scopeId = input.scope === 'global' ? null : (input.scopeId ?? null);
  if (input.scope !== 'global' && !scopeId)
    throw new KodaError('egress.invalid_host', { detail: 'scope_id' });
  return { host, scopeId };
}

export interface AllowedHostsQuery {
  agentId: string;
  repoId: string | null;
  restricted: boolean;
  rules: readonly CompiledRule[];
}

export function createEgressStore(ctx: StoreContext) {
  const { db, clock, covered } = ctx;

  function valid(row: HostRow): boolean {
    if (row.source === 'default') return true;
    if (!covered.unlocked() || row.mac === 'unsigned') return false;
    return covered.verify(
      'egress_hosts',
      egressKey(row.host, row.scope, row.scope_id),
      canonicalBytes(EGRESS_COLUMNS, row),
      row.mac,
    );
  }

  function sign(tx: WriteTx, row: Omit<HostRow, 'id' | 'mac' | 'created_at'>, ticket: unknown) {
    const key = egressKey(row.host, row.scope, row.scope_id);
    const mac = covered.sign('egress_hosts', key, canonicalBytes(EGRESS_COLUMNS, row), tx, ticket);
    tx.conn
      .prepare(
        "UPDATE egress_hosts SET mac = ? WHERE host = ? AND scope = ? AND IFNULL(scope_id, '') = ?",
      )
      .run(mac, row.host, row.scope, row.scope_id ?? '');
  }

  return {
    list(filter: {
      scope?: Scope | undefined;
      scopeId?: string | undefined;
      cursor?: string | undefined;
    }) {
      const after = filter.cursor ? decodeCursor(filter.cursor) : null;
      const rows = db.conn
        .prepare(
          `SELECT * FROM egress_hosts
           WHERE (@scope IS NULL OR scope = @scope) AND (@scopeId IS NULL OR scope_id = @scopeId)
             AND (@after IS NULL OR id > @after)
           ORDER BY id LIMIT @limit`,
        )
        .all({
          scope: filter.scope ?? null,
          scopeId: filter.scopeId ?? null,
          after: after?.[0] ?? null,
          limit: PAGE + 1,
        }) as HostRow[];
      return pageOf(rows, PAGE, view, (r) => [r.id, r.host]);
    },

    async add(input: EgressInput, _by: Principal): Promise<CommandResult<{ ok: true }>> {
      const { host, scopeId } = normaliseHost(input);
      if (!covered.unlocked()) throw new KodaError('vault.locked');
      const row = {
        host,
        class: input.class,
        scope: input.scope,
        scope_id: scopeId,
        source: 'user' as const,
      };
      const key = egressKey(host, input.scope, scopeId);
      const ticket = await covered.prepare([
        { table: 'egress_hosts', key, op: 'insert', values: row },
      ]);
      return db.write((tx) => {
        const { n } = tx.conn
          .prepare("SELECT count(*) AS n FROM egress_hosts WHERE source = 'user'")
          .get() as { n: number };
        if (n >= MAX_USER_HOSTS) throw new KodaError('egress.limit_reached');
        tx.conn
          .prepare(
            `INSERT INTO egress_hosts (host, class, scope, scope_id, source, created_at)
             VALUES (@host, @class, @scope, @scope_id, 'user', @at)
             ON CONFLICT (host, scope, IFNULL(scope_id, '')) DO UPDATE SET class = @class, source = 'user'`,
          )
          .run({ ...row, at: clock.now() });
        sign(tx, row, ticket);
        return {
          value: { ok: true as const },
          changeSeq: ctx.feed.append(tx, [guardrailsChange(key)]),
        };
      });
    },

    /** Removing narrows: allowed while locked (a deleted row grants nothing). */
    remove(input: EgressInput, _by: Principal): CommandResult<{ ok: true }> {
      const { host, scopeId } = normaliseHost(input);
      return db.write((tx) => {
        tx.conn
          .prepare(
            "DELETE FROM egress_hosts WHERE host = ? AND scope = ? AND IFNULL(scope_id, '') = ?",
          )
          .run(host, input.scope, scopeId ?? '');
        const changeSeq = ctx.feed.append(tx, [
          guardrailsChange(egressKey(host, input.scope, scopeId), 'delete'),
        ]);
        return { value: { ok: true as const }, changeSeq };
      });
    },

    /** The hosts the sandbox proxy allows a run, with their class (§5.11). */
    allowedHosts(q: AllowedHostsQuery): Map<string, Class> {
      const rows = db.conn
        .prepare(
          `SELECT * FROM egress_hosts WHERE scope = 'global'
             OR (scope = 'agent' AND scope_id = ?) OR (scope = 'repo' AND scope_id = ?)`,
        )
        .all(q.agentId, q.repoId ?? '') as HostRow[];
      const out = new Map<string, Class>();
      for (const row of rows) {
        if (!valid(row)) continue;
        if (q.restricted && row.class !== 'fetch-only') continue;
        out.set(row.host, out.get(row.host) === 'write-capable' ? 'write-capable' : row.class);
      }
      if (!q.restricted) {
        for (const rule of q.rules) {
          if (rule.effect === 'allow' && rule.matcher.kind === 'host')
            out.set(rule.matcher.host, 'write-capable');
        }
      }
      for (const rule of q.rules) {
        if (rule.effect === 'ask' && rule.matcher.kind === 'host') out.delete(rule.matcher.host);
      }
      return out;
    },
  };
}

export type EgressStore = ReturnType<typeof createEgressStore>;
