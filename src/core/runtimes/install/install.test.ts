import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { writeFileSync, existsSync, statSync, realpathSync } from 'node:fs';
import { createProviders } from '../../providers';
import { modelRefsOverDb } from '../../agents';
import { migratedTestDb } from '../../db/testing';
import { fixture, caller } from './fixture';

import { tempDir } from '../../kernel/testing';
import type { Secrets } from '../../secrets';
import type { SignInCommand } from '../../terminals';
import { createRuntimeInstalls, type InstallDeps } from './index';

const kind = 'claude-cli';
let t: ReturnType<typeof migratedTestDb>,
  secrets: Secrets,
  dir: ReturnType<typeof tempDir>,
  deps: InstallDeps,
  installs: ReturnType<typeof createRuntimeInstalls>;
const terminal = vi.fn(async (_cmd: SignInCommand) => ({
  id: t.ids.next('trm'),
  exited: new Promise<number>(() => {}),
}));
function peer(version = '2.1.351', code = 0, help = '--effort auth status') {
  const path = join(dir.path, 'claude');
  writeFileSync(
    path,
    `#!/bin/sh
case "$1" in
 --version) echo "${version} (Claude Code)";;
 --help) echo "${help}";;
 auth) test -z "$NOT_ALLOWED" || exit 8; echo '{"loggedIn":true,"email":"a@example.test"}'; exit ${code};;
esac
`,
    { mode: 0o700 },
  );
  return path;
}
beforeEach(async () => {
  t = migratedTestDb();
  dir = tempDir();
  ({ deps, secrets } = await fixture(t, dir, terminal));
  installs = createRuntimeInstalls(deps);
});
afterEach(() => {
  installs?.close();
  secrets.close();
  dir.cleanup();
  t.close();
  terminal.mockClear();
});
it.skipIf(process.platform === 'win32')(
  'L05 §5.3: a host without CLI access never launches a binary from the ambient search path',
  async () => {
    peer();
    installs.close();
    installs = createRuntimeInstalls({ ...deps, discovery: 'disabled' });
    expect((await installs.service.detect({ kind }, caller)).value[0]).toMatchObject({
      installed: false,
    });
    installs.close();
    installs = createRuntimeInstalls({ ...deps, discovery: 'path' });
    expect((await installs.service.detect({ kind }, caller)).value[0]).toMatchObject({
      installed: true,
    });
  },
);

const detect = () => installs.service.detect({ kind }, caller);
const flag = (enabled = true) =>
  installs.service.setFlag({ kind, enabled, disclosureVersion: 1 }, caller);
const login = async (isolated = true) =>
  (await installs.service.addLogin({ runtime: kind, isolated }, caller)).value.credentialId;
it.skipIf(process.platform === 'win32')(
  'L05 AC 18 uses the reviewed helper when a Claude hook cannot receive an environment token',
  async () => {
    peer(undefined, 0, '--permission-prompt-tool --effort');
    await detect();
    await flag();
    const id = await login();
    expect(installs.facts(id, null).mediation).toBe('helper');
    expect(installs.tokenVia(kind)).toBe('file');
  },
);
it.skipIf(process.platform === 'win32')(
  'L05 AC 4 detects the vendor CLI but refuses a below-minimum version',
  async () => {
    peer('1.0.0');
    expect((await detect()).value[0]).toMatchObject({
      installed: true,
      supported: false,
      version: '1.0.0',
    });
    await expect(flag()).rejects.toMatchObject({ code: 'runtime.version_unsupported' });
  },
);
it.skipIf(process.platform === 'win32')(
  'L05 AC 5 signed out stays disconnected and duplicate system login is rejected',
  async () => {
    peer(undefined, 1);
    await detect();
    await flag();
    const credentialId = await login(false);
    expect((await installs.service.probe({ credentialId }, caller)).value.signedIn).toBe(false);
    expect(
      (await installs.subscriptions.subscriptionOptions({}, caller)).find((s) => s.runtime === kind)
        ?.signedIn,
    ).toBe(false);
    await expect(login(false)).rejects.toMatchObject({ code: 'runtime.system_login_exists' });
  },
);
it.skipIf(process.platform === 'win32')(
  'L05 AC 6 L05 AC 7 L05 AC 18 L05 AC 21 isolated CLI sign-in and system login are distinct, without assumed mediation',
  async () => {
    peer();
    await detect();
    await flag();
    const credentialId = await login();
    const facts = installs.facts(credentialId, null);
    expect((await installs.service.capabilities({ credentialId }, caller)).permissionModes).toEqual(
      ['plan', 'full-access'],
    );
    expect(facts).toMatchObject({ mediation: 'none', effort: true, systemLogin: false });
    await installs.service.signIn({ credentialId }, caller);
    const cmd = terminal.mock.calls[0]?.[0];
    expect(cmd?.env.NOT_ALLOWED).toBeUndefined();
    expect(cmd?.callbacks).toBeUndefined();
    const home = join(realpathSync(t.dir), 'runtimes', kind, credentialId);
    expect(cmd?.env.CLAUDE_CONFIG_DIR).toBe(home);
    expect(statSync(home).mode & 0o777).toBe(0o700);
    expect(installs.facts(await login(false), null).systemLogin).toBe(true);
    installs.expired(credentialId);
    expect(() => installs.facts(credentialId, null)).toThrow(
      expect.objectContaining({ code: 'provider.cli_signed_out' }),
    );
  },
);
it.skipIf(process.platform === 'win32')(
  'L05 AC 13 a raw flag cannot replay revoked acceptance',
  async () => {
    peer();
    await detect();
    await flag();
    const id = await login();
    await flag(false);
    t.db.conn.prepare("update settings set value='true' where key='runtimes.claudeCli'").run();
    expect(() => installs.facts(id, null)).toThrow(
      expect.objectContaining({ code: 'runtime.disclosure_required' }),
    );
  },
);
it.skipIf(process.platform === 'win32')(
  'L05 §5 account comparison is installation-bound, measured and revoked on logout',
  async () => {
    peer();
    await detect();
    await flag();
    const isolated = await login();
    const system = await login(false);
    const listing = async () =>
      (await installs.service.list({}, caller)).find((entry) => entry.kind === kind);
    const entry = await listing();
    expect(entry).toMatchObject({
      disclosureVersion: 1,
      installable: true,
      loginAvailable: true,
      oneShot: false,
    });
    expect(entry?.credentials).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: isolated, isolated: true, sameAccountAsSystem: true }),
        expect.objectContaining({ id: system, isolated: false }),
      ]),
    );
    expect(JSON.stringify(entry)).not.toContain('a@example.test');
    expect(JSON.stringify(entry)).not.toContain(dir.path);
    installs.expired(system);
    expect((await listing())?.credentials.find((c) => c.id === isolated)).not.toHaveProperty(
      'sameAccountAsSystem',
    );
  },
);
it.skipIf(process.platform === 'win32')(
  'L06 §5.8 switched session capabilities do not inherit the saved agent credential',
  async () => {
    peer();
    await detect();
    await flag();
    const id = await login();
    const agentId = t.ids.next('agt'),
      sessionId = t.ids.next('ses');
    const resolve = vi.fn(() => ({ id, hostId: null }));
    deps.sessionCredential = resolve;
    expect(
      (await installs.service.capabilities({ agentId, sessionId }, caller)).permissionModes,
    ).toEqual(['plan', 'full-access']);
    expect(resolve).toHaveBeenCalledWith(agentId, sessionId);
    await expect(async () =>
      installs.service.capabilities({ agentId, sessionId, hostId: t.ids.next('hst') }, caller),
    ).rejects.toMatchObject({ code: 'runtime.blocked_by_policy' });
    deps.agentCredential = () => id;
    delete deps.sessionCredential;
    await expect(async () =>
      installs.service.capabilities({ agentId, sessionId }, caller),
    ).rejects.toMatchObject({ code: 'provider.not_found' });
  },
);
it('L05 AC 34 installer prefills without Enter', async () => {
  await installs.service.openInstaller({ kind }, caller);
  const prefill = terminal.mock.calls[0]?.[0].prefill;
  expect(prefill).toBeTruthy();
  expect(prefill).not.toMatch(/[\r\n]/);
});
it('L05 AC 43 planted workspace path is never executed', async () => {
  const path = join(deps.workspaceFolder(), 'claude'),
    marker = join(dir.path, 'marker');
  writeFileSync(path, `#!/bin/sh\necho x > "${marker}"`, { mode: 0o700 });
  t.db.conn
    .prepare(
      "insert into runtime_installs(host_id,kind,path,path_source,platform,detected_at) values('hst_local',?,?,'user','linux',0)",
    )
    .run(kind, path);
  await expect(detect()).rejects.toMatchObject({ code: 'runtime.not_executable' });
  expect(existsSync(marker)).toBe(false);
});
it.skipIf(process.platform === 'win32')(
  'L05 AC 17 bind ACP trust to the reviewed command and arguments',
  async () => {
    const cmd = peer();
    const { value: agent } = await installs.service.addAcpAgent(
      { name: 'My Agent', command: cmd, args: ['a'] },
      caller,
    );
    const custom = `acp:acp_${agent.id.slice(4)}` as const;
    const entries = async (principal: 'local-desktop' | 'device:test') =>
      (await installs.service.list({}, { ...caller, principal })).find(
        (entry) => entry.kind === custom,
      );
    expect((await entries(caller.principal))?.acpAgent).toEqual(agent);
    expect(await entries('device:test')).not.toHaveProperty('acpAgent');
    await expect(installs.service.detect({ kind: custom }, caller)).rejects.toMatchObject({
      code: 'runtime.blocked_by_policy',
    });
    const request = { id: agent.id, reviewHash: agent.reviewHash };
    expect((await installs.service.trustAcpAgent(request, caller)).value.trusted).toBe(true);
    t.db.conn.prepare("update acp_agents set args_json='[]' where id=?").run(agent.id);
    await expect(installs.service.trustAcpAgent(request, caller)).rejects.toMatchObject({
      code: 'runtime.ack_stale',
    });
    await expect(installs.service.detect({ kind: custom }, caller)).rejects.toMatchObject({
      code: 'runtime.blocked_by_policy',
    });
  },
);
it.skipIf(process.platform === 'win32')(
  'L05 AC 12 Google ACP login cannot reuse a system identity or launch without a vault key',
  async () => {
    const { value: agent } = await installs.service.addAcpAgent(
      { name: 'Gemini', command: peer() },
      caller,
    );
    await installs.service.trustAcpAgent({ id: agent.id, reviewHash: agent.reviewHash }, caller);
    await expect(
      installs.service.detect({ kind: `acp:acp_${agent.id.slice(4)}` }, caller),
    ).rejects.toMatchObject({ code: 'runtime.blocked_by_policy' });
  },
);
it.skipIf(process.platform === 'win32')(
  'L05 AC 43 fresh path and credential identity checked again after approval',
  async () => {
    peer();
    await detect();
    await flag();
    const id = await login();
    peer('2.1.352');
    expect(() => installs.facts(id, null)).toThrow(
      expect.objectContaining({ code: 'runtime.not_executable' }),
    );
    t.db.conn.prepare('update provider_credentials set config_dir=null where id=?').run(id);
    expect(() => installs.facts(id, null)).toThrow(
      expect.objectContaining({ code: 'runtime.blocked_by_policy' }),
    );
  },
);

it('L05 AC 28 matches accounts before age and leaves callbacks to the host terminal', async () => {
  const hostId = t.ids.next('hst');
  const runtime = 'codex';
  const directory = vi.fn((id: string) => '/n/test/cli/' + id);
  const scratch = vi.fn(() => ({ dir: '/scratch', close: vi.fn() }));
  const forward = vi.fn();
  deps.signInNotice = vi.fn();
  let account = 'first';
  const probe = vi.fn(async () => ({ signedIn: true, account, models: 0, listing: [] }));
  deps.remote = () => ({
    platform: 'linux',
    env: { HOME: '/remote' },
    shell: '/bin/sh',
    executable: () => ({ path: '/bin/codex', stamp: 'remote' }),
    directory,
    remove: vi.fn(),
    scratch,
    forward,
    probe,
    run: async () => ({ stdout: 'codex-cli 0.178.0', code: 0 }),
  });
  await installs.service.detect({ kind: runtime, hostId }, caller);
  await installs.service.setFlag({ kind: runtime, disclosureVersion: 1, enabled: true }, caller);
  const add = async (target: string) =>
    (await installs.service.addLogin({ runtime, hostId: target, isolated: true }, caller)).value
      .credentialId;
  const oldest = await add(hostId);
  account = 'match';
  const other = await add(hostId);
  const sourceHost = t.ids.next('hst'),
    source = await add(sourceHost);
  expect(installs.facts(source, hostId).credentialId).toBe(other);
  expect(Object.keys(installs.facts(source, hostId))).not.toContain('env');
  installs.expired(other);
  expect(installs.facts(source, hostId).credentialId).toBe(oldest);
  installs.expired(oldest);
  expect(() => installs.facts(source, hostId)).toThrow(
    expect.objectContaining({ code: 'runtime.host_login_missing' }),
  );
  let resolveExit!: (code: number) => void;
  const exited = new Promise<number>((resolve) => {
    resolveExit = resolve;
  });
  terminal.mockResolvedValueOnce({ id: t.ids.next('trm'), exited });
  await installs.service.signIn({ credentialId: oldest }, caller);
  expect(terminal.mock.calls[0]?.[0]).toMatchObject({
    hostId,
    argv: ['/bin/codex', 'login'],
    env: { CODEX_HOME: '/n/test/cli/' + oldest },
  });
  expect(forward).not.toHaveBeenCalled();
  expect(terminal.mock.calls[0]?.[0].callbacks).toBeDefined();
  resolveExit(0);
  await vi.waitFor(() => expect(probe).toHaveBeenCalledTimes(4));
  expect(forward).not.toHaveBeenCalled();
});
it.skipIf(process.platform === 'win32')(
  'L04 AC 19 removal after restore never deletes an unauthenticated config path',
  async () => {
    peer();
    await detect();
    await flag();
    const id = await login();
    const config = join(realpathSync(t.dir), 'runtimes', kind, id);
    expect(existsSync(config)).toBe(true);
    t.db.conn.prepare('delete from runtime_authorizations where id=?').run(id);
    expect(() => installs.facts(id, null)).toThrow();
    t.db.write((tx) => {
      installs.providers.remove(tx, id);
      tx.conn
        .prepare(
          'update provider_connections set default_credential_id=null where default_credential_id=?',
        )
        .run(id);
      tx.conn.prepare('delete from provider_credentials where id=?').run(id);
    });
    expect(existsSync(config)).toBe(true);
  },
);
it.skipIf(process.platform === 'win32')(
  'L04 AC 20 L04 AC 25 L05 AC 5 attaches a CLI login through Providers, never through a Google subscription',
  async () => {
    const network = vi.fn(() => {
      throw new Error('unexpected provider request');
    });
    const p = createProviders({
      ...t,
      events: deps.events,
      bus: deps.bus,
      agents: modelRefsOverDb(t),
      secrets: secrets.store,
      secretInfo: secrets.info,
      net: {
        probe: network,
        listModels: network,
        openRouterKey: network,
        pull: network,
        discoverLocal: async () => [],
        keyOrigin: network,
        checkBaseUrl: network,
      },
      catalogue: { lookup: () => null, onRefreshed: () => vi.fn() },
      prices: { current: () => null },
      settings: { testTimeoutSeconds: () => 20 },
      defaults: {
        onModelsUsable: vi.fn(),
        onFirstConnected: vi.fn(),
        onConnectionRemoved: vi.fn(),
        onModelsWithdrawn: vi.fn(),
      },
      jobs: {
        enqueue: network,
        snapshot: network,
        get: network,
        onChange: () => vi.fn(),
        register: vi.fn(),
        poke: vi.fn(),
        cancel: vi.fn(),
      },
    });

    p.start({ safeMode: false });
    try {
      const provision = p.attachCli(installs.providers);
      const google = p.directory.connections().find((c) => c.brand === 'google');
      const anthropic = p.directory.connections().find((c) => c.brand === 'anthropic');
      if (!google || !anthropic) throw new Error('missing seed');
      const add = (connectionId: string) =>
        provision.addCredential({ connectionId, kind: 'cli', label: 'work' }, caller);
      await expect(add(google.id)).rejects.toMatchObject({
        code: 'provider.subscription_unsupported',
      });
      peer();
      await detect();
      await flag();
      const credential = await add(anthropic.id);
      expect(credential.value).toMatchObject({ kind: 'cli', isDefault: true, status: 'ok' });
      expect(
        p.directory
          .models(anthropic.id)
          .map((m) => m.slug)
          .sort(),
      ).toEqual(['haiku', 'opus', 'sonnet']);
      const view = () => p.facade.list({}, caller).find((r) => r.id === anthropic.id);
      expect(view()).toMatchObject({
        usageState: 'unknown',
        auth: 'subscription',
        status: 'connected',
      });
      p.recordAuthFailure(credential.value.id);
      expect(view()?.status).not.toBe('connected');
      expect(network).not.toHaveBeenCalled();
      await expect(installs.prepare(credential.value.id, null)).rejects.toMatchObject({
        code: 'provider.cli_signed_out',
      });
    } finally {
      p.stop();
      await p.settled();
    }
  },
);
it.skipIf(process.platform === 'win32')(
  'L05 AC 34 closing the installer triggers fresh detection',
  async () => {
    peer();
    terminal.mockResolvedValueOnce({ id: t.ids.next('trm'), exited: Promise.resolve(0) });
    await installs.service.openInstaller({ kind }, caller);
    await vi.waitFor(async () =>
      expect(
        (await installs.service.list({}, caller)).find((r) => r.kind === kind)?.installed,
      ).toBe(true),
    );
  },
);
it.skipIf(process.platform === 'win32')(
  'L05 AC 4 user detection reads PATH once in an isolated shell, dropping relative entries and startup chatter',
  async () => {
    const { mkdirSync, readFileSync } = await import('node:fs');
    const bin = join(dir.path, 'login-bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'claude'), '#!/bin/sh\necho 2.1.351\n', { mode: 0o700 });
    writeFileSync(
      deps.shell,
      `#!/bin/sh
 test "$1" = -ilc || exit 1
 test -z "$NOT_ALLOWED" || exit 2
 echo called >> "$HOME/reads"
 echo banner
 echo "KODA_PATH=.:relative:$HOME/login-bin"
 `,
      { mode: 0o700 },
    );
    expect((await detect()).value[0]?.version).toBe('2.1.351');
    await detect();
    expect(readFileSync(join(dir.path, 'reads'), 'utf8')).toBe('called\n');
  },
);
it('L05 AC 12 L05 AC 17 interactive ACP login requires the advertised terminal method and never accepts a startup override', async () => {
  const script = join(dir.path, 'terminal.cjs');
  const peerScript = (env: boolean) =>
    writeFileSync(
      script,
      `
 const lines=require('node:readline').createInterface({input:process.stdin});
 lines.on('line',line=>{
 const {method,id,params}=JSON.parse(line);
 if(method==='initialize'&&params.clientCapabilities.auth.terminal)console.log(JSON.stringify({id,result:{protocolVersion:1,authMethods:[{id:'sign-in',type:'terminal',name:'Sign in',args:['auth','login'],env:${env ? "{PATH:'bad'}" : '{}'}}]}}));
 else if(method==='session/new')console.log(JSON.stringify({id,error:{code:-32000}}));
 else process.exit(1);
 });
`,
    );
  peerScript(true);
  const { value: agent } = await installs.service.addAcpAgent(
    { name: 'Terminal', command: process.execPath, args: [script] },
    caller,
  );
  await installs.service.trustAcpAgent({ id: agent.id, reviewHash: agent.reviewHash }, caller);
  const runtime = `acp:acp_${agent.id.slice(4)}` as const;
  await installs.service.detect({ kind: runtime }, caller);
  await installs.service.setFlag({ kind: 'acp', enabled: true, disclosureVersion: 1 }, caller);
  const {
    value: { credentialId },
  } = await installs.service.addLogin({ runtime, isolated: true }, caller);
  await expect(installs.service.signIn({ credentialId }, caller)).rejects.toMatchObject({
    code: 'runtime.blocked_by_policy',
  });
  expect(terminal).not.toHaveBeenCalled();
  const available = async () =>
    (await installs.service.list({}, caller)).find((entry) => entry.kind === runtime)
      ?.loginAvailable;
  expect(await available()).toBe(false);
  peerScript(false);
  await installs.service.signIn({ credentialId }, caller);
  expect(await available()).toBe(true);
  expect(terminal.mock.calls[0]?.[0].argv).toEqual([agent.command, script, 'auth', 'login']);
});
it.skipIf(process.platform === 'win32')(
  'L05 AC 13 discards support when an executable changes before acceptance',
  async () => {
    peer();
    await detect();
    peer('1.0.0');
    await expect(flag()).rejects.toMatchObject({ code: 'runtime.version_unsupported' });
  },
);
it.skipIf(process.platform === 'win32')(
  'L05 AC 5 inconclusive status is an error on first probe and never marks the login as connected',
  async () => {
    const path = peer();
    writeFileSync(path, '#!/bin/sh\necho 2.1.351\n');
    await detect();
    await flag();
    const id = await login();
    expect(
      (await installs.service.list({}, caller))
        .find((r) => r.kind === kind)
        ?.credentials.find((c) => c.id === id)?.status,
    ).toBe('error');
  },
);
