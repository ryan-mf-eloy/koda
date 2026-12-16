import { AccountIdSchema } from '@koda/contracts/entities/integrations';
import * as z from 'zod';
import { McpServerIdSchema } from '@koda/contracts/entities/mcp';
import { Sha256Schema } from '@koda/contracts/entities/uploads';
import {
  publishEvent,
  type Db,
  type ChangeFeed,
  type EventPublisher,
  type WriteTx,
} from '../../db';
import { KodaError, type Clock } from '../../kernel';

import { configSchema } from './fields';
import { invalid } from './review';
export { serverDetails, serverView } from './views';

export interface Store extends EventPublisher {
  db: Db;
  clock: Clock;
  feed: ChangeFeed;
}
export interface Locks {
  put(bytes: Buffer, ownerId: string): Promise<string>;
  get(id: string): Promise<Buffer>;
  drop(tx: WriteTx, id: string, ownerId: string): void;
  retain(tx: WriteTx, id: string, ownerId: string): void;
}
import { origin, pins, serverRecord, type Server } from './identity';
export { serverRecord, type Server, type Pins } from './identity';
const rowSchema = z.object({
  id: McpServerIdSchema,
  name: z.string(),
  scope_kind: z.string(),
  scope_id: z.string().nullable(),
  transport: z.string(),
  origin,
  integration_account_id: AccountIdSchema.nullable(),
  host_id: z.string().nullable(),
  launch_kind: z.string().nullable(),
  package_name: z.string().nullable(),
  package_version: z.string().nullable(),
  package_integrity: z.string().nullable(),
  lock_hash: z.string().nullable(),
  lock_blob_id: z.string().nullable(),
  command: z.string().nullable(),
  cwd: z.string().nullable(),
  args_json: z.string(),
  env_json: z.string(),
  headers_json: z.string(),
  url: z.string().nullable(),
  url_ref: z.string().nullable(),
  url_missing: z.number().optional(),
  auth_kind: z.string(),
  sandbox: z.number(),
  sandbox_hosts_json: z.string(),
  app_origins_json: z.string(),
  oauth_allowed_origins_json: z.string(),
  enabled: z.number(),
  config_hash: Sha256Schema,
  consented_hash: Sha256Schema.nullable(),
  auto_accept_tool_changes: z.number(),
  run_install_scripts: z.number(),
  call_timeout_ms: z.number(),
  idle_stop_ms: z.number(),
  concurrency: z.number(),
  registry_ref: z.string().nullable(),
  import_source: z.string().nullable(),
  file_hashes_json: z.string(),
});
function readConfig(r: z.infer<typeof rowSchema>) {
  const kind = r.launch_kind;
  const pkg = { kind, name: r.package_name, version: r.package_version ?? undefined };
  const launch =
    kind === 'binary'
      ? { kind, command: r.command }
      : kind === 'oci'
        ? { ...pkg, digest: r.package_integrity }
        : kind
          ? { ...pkg, bin: r.command ?? undefined }
          : undefined;
  return configSchema.parse({
    name: r.name,
    transport: r.transport,
    scope: r.scope_id ? { kind: r.scope_kind, id: r.scope_id } : { kind: r.scope_kind },
    launch,
    cwd: r.cwd ?? undefined,
    hostId: r.host_id ?? undefined,
    args: JSON.parse(r.args_json),
    env: JSON.parse(r.env_json),
    headers: JSON.parse(r.headers_json),
    url: r.url ?? undefined,
    urlRef: r.url_ref,
    urlMissing: Boolean(r.url_missing),
    sandbox: Boolean(r.sandbox),
    sandboxHosts: JSON.parse(r.sandbox_hosts_json),
    appOrigins: JSON.parse(r.app_origins_json),
    authKind: r.auth_kind,
    runInstallScripts: Boolean(r.run_install_scripts),
    autoAcceptToolChanges: Boolean(r.auto_accept_tool_changes),
    callTimeoutMs: r.call_timeout_ms,
    idleStopMs: r.idle_stop_ms,
    concurrency: r.concurrency,
    registryRef: r.registry_ref ?? undefined,
  });
}
export function readServer(d: Pick<Store, 'db'>, id: string) {
  const raw = d.db.conn.prepare('SELECT * FROM mcp_servers WHERE id=?').get(id);
  if (!raw) throw new KodaError('mcp.not_found');
  try {
    const r = rowSchema.parse(raw);
    const config = readConfig(r);
    const p = pins.parse({
      files: JSON.parse(r.file_hashes_json),
      integrity: r.package_integrity ?? undefined,
      lockHash: r.lock_hash ?? undefined,
      lockId: r.lock_blob_id ?? undefined,
    });
    const origins = z.array(z.string()).parse(JSON.parse(r.oauth_allowed_origins_json));
    const row = serverRecord(
      r.id,
      { config, claim() {} },
      p,
      origins,
      r.import_source ?? undefined,
    );
    if (row.hash !== r.config_hash) throw new KodaError('mcp.hash_stale');
    return {
      ...row,
      origin: r.origin,
      accountId: r.integration_account_id ?? undefined,
      enabled: Boolean(r.enabled),
      accepted: r.consented_hash,
    };
  } catch (e) {
    if (e instanceof KodaError) throw e;
    return invalid();
  }
}
function columns(s: Server) {
  const { id, pins: p, config: c } = s;
  const l = c.launch;
  const pkg = l && l.kind !== 'binary' ? l : null;
  return {
    id,
    name: c.name,
    origin: s.origin,
    transport: c.transport,
    scope_kind: c.scope.kind,
    scope_id: c.scope.kind === 'workspace' ? null : c.scope.id,
    host_id: c.hostId ?? null,
    launch_kind: l?.kind ?? null,
    command:
      l?.kind === 'binary' ? l.command : pkg && pkg.kind !== 'oci' ? (pkg.bin ?? null) : null,
    package_name: pkg?.name ?? null,
    package_version: pkg?.version ?? null,
    package_integrity: p.integrity ?? null,
    lock_hash: p.lockHash ?? null,
    lock_blob_id: p.lockId ?? null,
    file_hashes_json: JSON.stringify(p.files),
    cwd: c.cwd ?? null,
    args_json: JSON.stringify(c.args),
    env_json: JSON.stringify(c.env),
    headers_json: JSON.stringify(c.headers),
    url: c.url ?? null,
    url_ref: c.urlRef,
    auth_kind: c.authKind,
    sandbox: +c.sandbox,
    sandbox_hosts_json: JSON.stringify(c.sandboxHosts),
    app_origins_json: JSON.stringify(c.appOrigins),
    oauth_allowed_origins_json: JSON.stringify(s.origins),
    auto_accept_tool_changes: +c.autoAcceptToolChanges,
    run_install_scripts: +c.runInstallScripts,
    call_timeout_ms: c.callTimeoutMs,
    idle_stop_ms: c.idleStopMs,
    concurrency: c.concurrency,
    registry_ref: c.registryRef ?? null,
    import_source: s.source ?? null,
    config_hash: s.hash,
  };
}
export function saveServer(
  d: Store & { locks?: Locks },
  s: Server,
  prior?: Server,
  confirm = false,
) {
  return d.db.write((tx) => {
    const same = prior?.hash === s.hash;
    if (prior && readServer(d, s.id).hash !== prior.hash) throw new KodaError('mcp.hash_stale');
    if (!prior && Number(tx.conn.prepare('SELECT count(*) FROM mcp_servers').pluck().get()) >= 100)
      invalid();
    const now = d.clock.now();
    const data = {
      ...columns(s),
      ...(s.config.urlMissing || prior?.config.urlMissing
        ? { url_missing: +s.config.urlMissing }
        : {}),
      updated_at: now,
      enabled: +Boolean((same || confirm) && prior?.enabled),
      consented_hash: confirm ? s.hash : same ? (prior?.accepted ?? null) : null,
      ...(prior ? {} : { created_at: now }),
    };
    const keys = Object.keys(data);
    const sql = prior
      ? 'UPDATE mcp_servers SET ' + keys.map((k) => k + '=@' + k).join(',') + ' WHERE id=@id'
      : 'INSERT INTO mcp_servers (' +
        keys.join(',') +
        ') VALUES (' +
        keys.map((k) => '@' + k).join(',') +
        ')';
    try {
      tx.conn.prepare(sql).run(data);
    } catch (e) {
      if (e instanceof Error && e.message.includes('UNIQUE')) throw new KodaError('mcp.name_taken');
      return invalid();
    }
    s.claim(tx, s.id);
    if (prior?.pins.lockId && prior.pins.lockId !== s.pins.lockId)
      d.locks?.drop(tx, prior.pins.lockId, s.id);
    if (s.pins.lockId) d.locks?.retain(tx, s.pins.lockId, s.id);
    if (!prior) publishEvent(d, tx, 'mcp.server_added', 'local-desktop', { serverId: s.id });
    if (!same && !confirm)
      publishEvent(d, tx, 'mcp.consent_required', 'system', { serverId: s.id });
    return d.feed.append(tx, [{ topic: 'mcp', entityId: s.id, op: 'upsert' }]);
  });
}
export function acceptServer(d: Store, id: string, hash: string) {
  const s = readServer(d, id);
  if (s.hash !== hash) throw new KodaError('mcp.hash_stale');
  return d.db.write((tx) => {
    tx.conn
      .prepare('UPDATE mcp_servers SET consented_hash=config_hash,updated_at=? WHERE id=?')
      .run(d.clock.now(), id);
    return d.feed.append(tx, [{ topic: 'mcp', entityId: id, op: 'upsert' }]);
  });
}
