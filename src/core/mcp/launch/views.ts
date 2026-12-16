import {
  McpConfigSchema,
  McpServerDetailsSchema,
  type McpServerView,
  type McpConsentSummary,
} from '@koda/contracts/entities/mcp';
import type { Server, Store } from './records';
import { runsShell } from './review';

const mask = '•••';
export function masked(s: Server) {
  const { urlMissing, urlRef, ...c } = s.config;
  const secretUrl = Boolean(urlMissing || urlRef);
  return McpConfigSchema.parse({
    ...c,
    secretUrl,
    url: secretUrl ? c.url + '/' + mask : c.url,
    args: c.args.map((a) => (typeof a === 'string' ? a : mask)),
    secretArgs: c.args.flatMap((a, i) => (typeof a === 'string' ? [] : [i])),
    env: c.env.map((e) => ({ key: e.key, set: Boolean(e.ref) })),
    headers: c.headers.map((h) => ({ name: h.name, set: Boolean(h.ref) })),
  });
}
export function summary(s: Server): McpConsentSummary {
  const c = masked(s);
  const launch = c.launch;
  const args = c.args.map((a) => JSON.stringify(a));
  const command =
    launch?.kind === 'binary' ? launch.command : launch ? launch.name + '@' + launch.version : '';
  const endpoint = c.url ?? [command, ...args].join(' ');
  const statements = [];
  if (c.transport === 'stdio' && !c.sandbox) statements.push({ key: 'mcp.consent.unsandboxed' });
  if (launch?.kind === 'binary' && runsShell(command, c.args))
    statements.push({ key: 'mcp.consent.runs_shell' });
  if (c.runInstallScripts) statements.push({ key: 'mcp.consent.install_scripts' });
  if (
    s.config.urlMissing ||
    c.env.some((e) => !e.set) ||
    c.headers.some((h) => !h.set) ||
    s.config.args.some((a) => typeof a !== 'string' && !a.ref)
  )
    statements.push({ key: 'mcp.consent.missing_value' });
  return {
    endpoint,
    statements,
    host: c.hostId,
    cwd: c.cwd,
    envKeys: c.env.map((e) => e.key),
    sandboxed: Boolean(c.sandbox),
    sandboxHosts: c.sandboxHosts ?? [],
    appOrigins: c.appOrigins ?? [],
    integrity: s.pins.integrity,
    lockHash: s.pins.lockHash,
    files: s.pins.files,
  };
}
export type State = Pick<McpServerView, 'status' | 'attention' | 'error'>;
export function serverView(
  d: Pick<Store, 'db'>,
  s: Server,
  state: State = { status: 'stopped' },
): McpServerView {
  const c = masked(s);
  const consentSummary = summary(s);
  const rows = d.db.conn
    .prepare(
      "SELECT name,state FROM mcp_tools WHERE server_id=? AND state<>'removed' ORDER BY name LIMIT 200",
    )
    .all(s.id) as { name: string; state: string }[];
  const attention =
    s.accepted !== s.hash
      ? 'consent'
      : (state.attention ??
        (rows.some((r) => r.state === 'changed') ? 'tools-changed' : undefined));
  return {
    id: s.id,
    name: c.name,
    transport: c.transport,
    enabled: s.enabled,
    origin: s.origin,
    scope: c.scope,
    accountId: s.accountId,
    configHash: s.hash,
    sandboxed: Boolean(c.sandbox),
    env: c.env,
    endpoint: consentSummary.endpoint,
    consentSummary,
    tools: rows.map((r) => r.name),
    toolCount: rows.length,
    ...state,
    attention,
  };
}
export function serverDetails(d: Pick<Store, 'db'>, s: Server, state?: State) {
  return McpServerDetailsSchema.parse({ ...serverView(d, s, state), config: masked(s) });
}
