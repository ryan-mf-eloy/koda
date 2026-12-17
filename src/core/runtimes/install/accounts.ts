import { ConnectionIdSchema } from '@koda/contracts/entities/provider';
import type { InstallKind } from '@koda/contracts/entities/runtime-access';
import { KodaError } from '../../kernel';
import type { CliAccess } from '../../providers';
import { authorized, changed } from './authority';
import { binding, addLogin, credential, type Login } from './credentials';
import { facts, launch } from './launch';
import type { Discovery } from './detection';
import type { InstallDeps, ProbeResult } from './ports';
import { builtins } from './registry';
import { acp } from './acp';

export function accounts(d: InstallDeps, s: Discovery) {
  const tested = new Map<
    string,
    { at: number; revision: string; listing: ProbeResult['listing'] }
  >();
  const interactive = new Map<string, boolean>();
  const pending = new Map<string, Promise<ProbeResult>>();
  const epoch = new Map<string, number>();
  let closed = false;
  let publish: Parameters<CliAccess['bind']>[0] | undefined;
  function save(row: Login, result: ProbeResult, latency: number) {
    const now = d.clock.now(),
      ok = result.signedIn;
    d.db.write((tx) => {
      tx.conn
        .prepare(
          `update provider_credentials set status=?,last_error=?,last_tested_at=?,updated_at=?,latency_ms=?,account=?,
 plan_name=case when plan_name_source='user' then plan_name else ? end,
 plan_name_source=case when plan_name_source='user' then plan_name_source when ? is null then null else 'runtime' end where id=?`,
        )
        .run(
          ok ? 'ok' : 'signed-out',
          ok ? null : 'provider.cli_signed_out',
          now,
          now,
          latency,
          result.account ?? null,
          result.plan ?? null,
          result.plan ?? null,
          row.id,
        );
      if ((row.status === 'ok') !== ok) {
        d.events.append(tx, {
          name: 'runtime.auth_changed',
          principal: 'system',
          payload: { credentialId: row.id, signedIn: ok },
        });
        if (
          tx.conn
            .prepare('select 1 from provider_connections where id=? and default_credential_id=?')
            .get(row.connection_id, row.id)
        ) {
          tx.afterCommit(() =>
            d.bus.emit(ok ? 'provider.connected' : 'provider.disconnected', {
              providerId: ConnectionIdSchema.parse(row.connection_id),
            }),
          );
        }
        if (!ok) tx.afterCommit(() => d.notice?.('provider.cli_signed_out', row.runtime, row.id));
      }
      changed(d, tx, row.connection_id);
    });
  }
  function invalidate(id: string) {
    epoch.set(id, (epoch.get(id) ?? 0) + 1);
    pending.delete(id);
    interactive.delete(id);
    tested.delete(id);
  }
  function expired(id: string) {
    invalidate(id);
    const row = credential(d, id);
    save(row, { signedIn: false, models: 0, listing: [] }, 0);
  }
  async function test(id: string, project: boolean) {
    const gen = epoch.get(id),
      row = credential(d, id),
      start = d.clock.now();
    await s.ensure(row.installation, row.host_id);
    const before = facts(s, row, false);
    const m = s.machine(row.host_id),
      child = d.ids.ulid(),
      scratch = m.scratch(child);
    try {
      const result = await m.probe(row.runtime, { ...launch(d, s, row, child), cwd: scratch.dir });
      if (
        closed ||
        epoch.get(id) !== gen ||
        facts(s, credential(d, id), false).revision !== before.revision
      )
        throw new KodaError('db.conflict');
      if (d.redactor.containsSecret(JSON.stringify(result)))
        throw new KodaError('runtime.protocol_error');
      save(row, result, d.clock.now() - start);
      if (row.installation.startsWith('acp:'))
        interactive.set(id, result.terminalArgs !== undefined);
      tested.delete(id);
      if (result.signedIn) {
        tested.set(id, {
          at: d.clock.now(),
          revision: facts(s, credential(d, id)).revision,
          listing: result.listing,
        });
        if (project) publish?.(row.connection_id, id, result.listing);
      }
      return result;
    } finally {
      d.redactor.release(`child:${child}`);
      scratch.close();
    }
  }
  function probe(id: string, project = true) {
    const existing = pending.get(id);
    if (existing) return existing;
    const gen = epoch.get(id);
    const task = test(id, project)
      .catch((error: unknown) => {
        if (
          !closed &&
          gen === epoch.get(id) &&
          error instanceof KodaError &&
          ['runtime.protocol_error', 'runtime.start_timeout', 'runtime.not_installed'].includes(
            error.code,
          )
        ) {
          d.db.write((tx) => {
            const change = tx.conn
              .prepare(
                `update provider_credentials set status='error', last_error=?,last_tested_at=?,updated_at=? where id=? and kind='cli' and (status='untested' or ?='runtime.not_installed')`,
              )
              .run(error.code, d.clock.now(), d.clock.now(), id, error.code);
            if (change.changes) changed(d, tx);
          });
        }
        throw error;
      })
      .finally(() => {
        if (pending.get(id) === task) pending.delete(id);
      });
    pending.set(id, task);
    return task;
  }
  async function create(
    kind: InstallKind,
    host: string | null,
    isolated: boolean,
    label?: string,
    connection?: string,
  ) {
    const saved = await addLogin(d, s, kind, host, isolated, label, connection);
    try {
      await probe(saved.value.credentialId);
    } catch {
      /* A failed probe must not lose the id of a committed login. */
    }
    return { ...saved, changeSeq: d.feed.head() };
  }
  const providers: CliAccess = {
    bind(fn) {
      publish = fn;
    },
    probe,
    expired,
    async quota(id) {
      const row = credential(d, id);
      if (row.runtime !== 'codex') return [];
      const fresh = await ready(row);
      const before = facts(s, fresh);
      const m = s.machine(row.host_id);
      if (!m.quota) return [];
      const child = d.ids.ulid(),
        scratch = m.scratch(child);
      try {
        const result = await m.quota({ ...launch(d, s, fresh, child), cwd: scratch.dir });
        if (closed || facts(s, credential(d, id)).revision !== before.revision) return [];
        return result;
      } finally {
        scratch.close();
      }
    },
    async addAgent(name, command, args) {
      return acp(d, s.machine(null)).addAcpAgent(
        { name, command, args },
        { principal: 'local-desktop', clientId: 'in-process' },
      );
    },
    async login(connection, label) {
      const brand = d.db.conn
        .prepare('select brand from provider_connections where id=?')
        .pluck()
        .get(connection);
      const kind = builtins.find((k) => s.definition(k).brand === brand);
      if (kind) return create(kind, null, true, label, connection);
      const ids = d.db.conn
        .prepare('select id from acp_agents where connection_id=?')
        .pluck()
        .all(connection);
      if (brand === 'acp' && ids.length === 1 && typeof ids[0] === 'string')
        return create(`acp:acp_${ids[0].slice(4)}`, null, true, label, connection);
      throw new KodaError('provider.subscription_unsupported');
    },
    remove(tx, id) {
      // A restored record can be removed without using its unauthenticated path.
      const row = tx.conn
        .prepare<[string], Login>("select * from provider_credentials where kind='cli' and id=?")
        .get(id);
      const cleanup =
        row?.config_dir && authorized(d, id, binding(row)) ? s.machine(row.host_id) : null;
      d.rowMac.revoke(tx, 'runtime_authorizations', id, 'system');
      tx.afterCommit(() => {
        invalidate(id);
        if (row && cleanup) cleanup.remove(id, row.runtime);
      });
    },
  };
  async function ready(row: Login) {
    await s.ensure(row.installation, row.host_id);
    if (row.status === 'signed-out') throw new KodaError('provider.cli_signed_out');
    const last = tested.get(row.id);
    if (
      !last ||
      last.revision !== facts(s, row, false).revision ||
      d.clock.now() - last.at >= 86400000
    )
      await probe(row.id);
    return credential(d, row.id);
  }
  return {
    providers,
    expired,
    probe,
    create,
    ready,
    tested,
    interactive,
    close: () => {
      closed = true;
    },
  };
}
