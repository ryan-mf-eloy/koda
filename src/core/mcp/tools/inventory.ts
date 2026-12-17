import type { ReviewDeps } from './review';
import { addPreferred, available, includeNative, type IndexEntry, updateIndex } from './projection';
import {
  type Observed,
  type ServerRow,
  entries,
  namespace,
  readServer,
  readToolRows,
  restoreEntries,
} from './records';
import type { Audience } from './definition';
import { stale } from './plan';
import { canonicalJson, toolDigest } from '../../tools';
import { KodaError } from '../../kernel';

export interface ApprovedTool {
  server: ServerRow;
  row: Observed;
}
interface Owner {
  origin: 'integration' | 'mcp';
  ref: string;
}
interface Selection {
  appServerId?: string;
  name?: string;
  owner?: Owner;
  scope?: { agentId: string; projectId?: string };
}
function included(server: ServerRow, { owner, scope }: Selection) {
  if (server.host_id) return false;
  if (owner?.origin === 'mcp' && (server.id !== owner.ref || server.integration_id)) return false;
  if (owner?.origin === 'integration' && server.integration_id !== owner.ref) return false;
  if (!scope || server.scope_kind === 'workspace') return true;
  if (server.scope_kind === 'agent') return scope.agentId === server.scope_id;
  return scope.projectId === server.scope_id;
}
interface Verified {
  name: string;
  transport: ServerRow['transport'];
  stored: ReturnType<typeof readToolRows>;
  rows: Observed[];
}

// Compare all SQLite scalars, including review inputs outside the definition hash.
function unchanged(before: Verified['stored'], after: Verified['stored']) {
  if (before.length !== after.length) return false;
  const columns = Object.keys(after[0] ?? {});
  return after.every((row, i) => {
    const prior = before[i];
    return prior && columns.every((key) => row[key] === prior[key]);
  });
}

export function createInventory(d: ReviewDeps) {
  let verified = new Map<string, Verified>();
  function read(server: ServerRow, next: Map<string, Verified>) {
    const target = namespace(server, d.policy);
    if (target.policy) return entries(d.db, server.id, target);
    const { id, name, transport } = server;
    const stored = readToolRows(d.db, id);
    const prior = verified.get(id);
    const rows =
      prior?.name === name && prior.transport === transport && unchanged(prior.stored, stored)
        ? prior.rows
        : restoreEntries(stored, target);
    next.set(id, { name, transport, stored, rows });
    return rows;
  }

  function serversFor(input: Selection) {
    const servers = d.db.conn.prepare<
      { id: string | null; integration: string | null; name: string | null; scoped: number },
      { id: string }
    >(
      `SELECT s.id FROM mcp_servers s LEFT JOIN integration_accounts a ON a.id=s.integration_account_id
    WHERE s.enabled=1 AND s.consented_hash=s.config_hash AND (@id IS NULL OR s.id=@id)
    AND (s.integration_account_id IS NULL OR (a.id IS NOT NULL AND (@scoped=0 OR a.status='connected')))
    AND (@integration IS NULL OR a.integration_id=@integration) AND (@name IS NULL OR
      (s.integration_account_id IS NULL AND instr(@name,'mcp__'||replace(s.name,'-','_')||'__')=1)
      OR (s.integration_account_id IS NOT NULL AND EXISTS
        (SELECT 1 FROM mcp_tools t WHERE t.server_id=s.id AND t.exposed_name=@name)))
    ORDER BY a.is_default DESC,a.connected_at,a.id,s.id`,
    );
    const { owner, name } = input;
    const id = input.appServerId ?? (owner?.origin === 'mcp' ? owner.ref : null);
    const integration = owner?.origin === 'integration' ? owner.ref : null;
    return servers.all({
      id,
      integration,
      name: name ?? null,
      scoped: Number(!!input.scope || input.appServerId !== undefined),
    });
  }

  function select(input: Selection, audience: Audience): ApprovedTool[] {
    const result: ApprovedTool[] = [];
    const next = new Map<string, Verified>();
    for (const record of serversFor(input)) {
      try {
        const server = readServer(d.db, record.id);
        if (!included(server, input)) continue;
        for (const row of read(server, next)) {
          if ((input.name === undefined || input.name === row.name) && available(row, audience))
            result.push({ server, row });
        }
      } catch (error) {
        if (!(error instanceof KodaError) || error.code !== 'mcp.hash_stale') throw error;
        if (input.owner) throw error;
      }
    }
    // Retain at most one selection and never hand cached objects to the caller.
    verified = next;
    return structuredClone(result);
  }
  const transaction = d.db.conn.transaction(select);
  function collect(input: Selection, audience: Audience) {
    return d.db.conn.inTransaction ? select(input, audience) : transaction(input, audience);
  }
  function approved(input: Selection = {}) {
    if (input.appServerId === undefined) return collect(input, 'model');
    if (!input.appServerId) return [];
    return collect(input, 'app');
  }
  function snapshot(owner: Owner) {
    const rows = new Map<string, IndexEntry>();
    for (const { server, row } of collect({ owner }, 'index')) {
      addPreferred(rows, { row, timeout: server.call_timeout_ms });
    }
    const index = includeNative(
      rows,
      owner.origin === 'integration' ? d.nativeIndex?.(owner.ref) : undefined,
    );
    const version = toolDigest(
      canonicalJson(
        [...index].map(([name, { row, timeout }]) => [name, row.hash, row.risk, timeout]),
      ),
    );
    return { index, version };
  }
  async function reindex(owner: Owner) {
    const { index, version } = snapshot(owner);
    const ref = {
      id: owner.ref,
      integration_id: owner.origin === 'integration' ? owner.ref : null,
    };
    await updateIndex(d.db, d.signing, ref, index, d.clock.now(), 'system', (tx) => {
      if (snapshot(owner).version !== version) stale();
      d.feed.append(tx, [{ topic: 'tools', entityId: null, op: 'invalidate' }]);
    });
  }
  return { approved, reindex };
}
