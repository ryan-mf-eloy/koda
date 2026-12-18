import type { InstallKind } from '@koda/contracts/entities/runtime-access';
import type { InputOf } from '../../procedures';
import type { MockContext } from '../handlers/types';
import { fail, result } from '../kernel';
import { LIMITS, limitReached, afterTest } from '../providers-ops';
import { emptyConnection } from '../providers-seed';
import type { MockConnection, MockCredential } from '../providers-state';
import type { Handlers } from '../code/shared';
import { ensure, family, local, registry, runtime, googlePeer, forBrand } from './state';

export function login(ctx: MockContext, id: string) {
  const credential = ctx.state.providers.credential(id);
  const identity = credential.login ?? fail('provider.not_found');
  ensure(ctx, identity.kind);
  return { credential, ...identity };
}
function connectionFor(ctx: MockContext, kind: InstallKind, id?: string) {
  const { providers } = ctx.state;
  const { brand } = registry[family(kind)];
  const existing = id
    ? providers.connection(id)
    : providers.connections.find((p) => p.brand === brand && !p.removable);
  if (existing) {
    if (!existing.enabled || existing.brand !== brand) fail('provider.subscription_unsupported');
    return existing;
  }
  if (providers.connections.length >= LIMITS.connections) limitReached('connections');
  const row = emptyConnection(brand, ctx.kernel.newId('prv'));
  providers.connections.push(row);
  return row;
}
export function providerRuntime(ctx: MockContext, connection: MockConnection): InstallKind {
  const builtin = forBrand(connection.brand);
  if (builtin) return builtin;
  if (connection.brand === 'acp') {
    const matches = [...ctx.state.runtimes.agents.values()].filter(
      (a) => a.connectionId === connection.id,
    );
    const [single] = matches;
    if (single && matches.length === 1) return `acp:${single.id}`;
  }
  return fail('provider.subscription_unsupported');
}

export function addLogin(ctx: MockContext, i: InputOf<'runtimes.addLogin'>, connectionId?: string) {
  local(i.hostId);
  if (ctx.state.vault.state !== 'unlocked') fail('vault.locked');
  const custom = ensure(ctx, i.runtime);
  if (custom && googlePeer(custom) && !i.isolated) fail('runtime.blocked_by_policy');
  const connection = connectionFor(ctx, i.runtime, custom?.connectionId ?? connectionId);
  const { providers } = ctx.state;
  const siblings = providers.credentialsOf(connection.id);
  if (siblings.length >= LIMITS.credentials) limitReached('credentials');
  if (
    !i.isolated &&
    providers.credentials.some((c) => c.login?.kind === i.runtime && !c.login.isolated)
  )
    fail('runtime.system_login_exists');
  const id = ctx.kernel.newId('crd');
  const label = i.label?.trim() ?? (i.isolated ? 'Login ' + id.slice(-6) : 'System login');
  if (siblings.some((c) => c.label.trim().toLowerCase() === label.toLowerCase()))
    fail('provider.label_taken');
  const credential: MockCredential = {
    id,
    connectionId: connection.id,
    kind: 'cli',
    label,
    masked: null,
    status: 'signed-out',
    lastError: null,
    lastTestedAt: ctx.kernel.iso(),
    latencyMs: null,
    rotateOnLimit: false,
    plan: null,
    outcome: 'auth',
    login: { kind: i.runtime, isolated: i.isolated },
  };
  providers.credentials.push(credential);
  if (!siblings.length) connection.defaultCredentialId = id;
  return result({ credentialId: id }, providers.touch(connection.id));
}
export function observe(ctx: MockContext, id: string) {
  const { credential, kind } = login(ctx, id);
  const { providers } = ctx.state;
  credential.lastTestedAt = ctx.kernel.iso();
  const signedIn = credential.status === 'ok';
  if (signedIn) afterTest(providers, credential, 'ok', ctx.kernel.now());
  const models = signedIn
    ? providers.modelsOf(credential.connectionId).filter((m) => m.available)
    : [];
  const selected = providers.connection(credential.connectionId).defaultCredentialId;
  if (selected === id) for (const m of models) m.profile = { ...m.profile, runtime: runtime(kind) };
  const plan = credential.plan?.name;
  return result(
    { signedIn, models: models.length, ...(signedIn && plan ? { plan } : {}) },
    providers.touch(credential.connectionId),
  );
}
function terminal(ctx: MockContext, title: string, prefill: string, complete: () => void) {
  const row = ctx.state.code.terminals.start(
    { kind: 'signin', title, cwd: '/mock' },
    prefill,
    (data) => {
      if (!data.includes('\r') && !data.includes('\n')) return false;
      complete();
      return true;
    },
  );
  return result({ terminalId: row.id }, ctx.kernel.head);
}
export const credentialHandlers = {
  'runtimes.addLogin': (i, ctx) => addLogin(ctx, i),
  'runtimes.signIn': ({ credentialId }, ctx) => {
    const { kind, credential } = login(ctx, credentialId);
    const name = registry[family(kind)].binary ?? fail('runtime.blocked_by_policy');
    return terminal(ctx, name, '', () => {
      const current = login(ctx, credentialId);
      if (current.credential !== credential) fail('provider.not_found');
      credential.status = 'ok';
      credential.outcome = 'ok';
      observe(ctx, credentialId);
    });
  },
  'runtimes.openInstaller': ({ hostId, kind }, ctx) => {
    local(hostId);
    const { installer, binary } = registry[family(kind)];
    if (!installer || !binary) fail('runtime.no_installer');
    return terminal(ctx, binary, installer, () => {
      ctx.state.runtimes.detected.set(kind, {
        version: registry[family(kind)].version,
        supported: true,
      });
      ctx.kernel.change('providers', null, 'invalidate');
    });
  },
  'runtimes.probe': ({ credentialId }, ctx) => observe(ctx, credentialId),
} satisfies Handlers;
