import type { AgentDirectory } from '../../agents';
import type { Db } from '../../db';
import type { ProviderDirectory } from '../../providers';
import type { ConnectionName, NameSource } from '../../usage';

/** Names for the rows of a report (L21 §5.9.3 and §5.9.5). The ledger stores only ids. */
export function createNameSource(deps: {
  db: Pick<Db, 'conn'>;
  agents: Pick<AgentDirectory, 'tombstone'>;
  providers: Pick<ProviderDirectory, 'connection'>;
}): NameSource {
  const { conn } = deps.db;
  // A report names an archived agent too, so the directory of active agents is not enough.
  const agent = conn.prepare('select name, role from agents where id = ?');
  const project = conn.prepare('select name, owner, forge from repos where id = ?');
  // The hours outlive the calls but have no index by model, so they come last.
  const model = conn
    .prepare(
      `select exists (select 1 from models where id = @id)
          or exists (select 1 from usage_events where model_id = @id)
          or exists (select 1 from usage_hourly where model_id = @id)`,
    )
    .pluck();
  function map<T>(ids: readonly string[], find: (id: string) => T | undefined) {
    const found = new Map<string, T>();
    for (const id of ids) {
      const value = find(id);
      if (value !== undefined) found.set(id, value);
    }
    return found;
  }
  return {
    connections: (ids) =>
      map<ConnectionName>(ids, (id) => {
        const row = deps.providers.connection(id);
        return (
          row && { brand: row.brand, name: row.name, local: row.defaultCredentialKind === 'local' }
        );
      }),
    agents: (ids) =>
      map<{ name: string; role?: string }>(ids, (id) => {
        const row = agent.get(id) as { name: string; role: string } | undefined;
        if (row) return row.role === '' ? { name: row.name } : row;
        const gone = deps.agents.tombstone(id);
        return gone ? { name: gone.name } : undefined;
      }),
    projects: (ids) =>
      map<{ name: string; slug?: string }>(ids, (id) => {
        const row = project.get(id) as { name: string; owner: string; forge: string } | undefined;
        if (!row) return undefined;
        return row.forge === 'local'
          ? { name: row.name }
          : { name: row.name, slug: `${row.owner}/${row.name}` };
      }),
    knownModel: (id) => model.get({ id }) === 1,
  };
}
