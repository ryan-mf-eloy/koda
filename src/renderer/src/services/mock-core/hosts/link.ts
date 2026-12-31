import { KodaError, type KodaErrorCode } from '@koda/contracts/errors';
import type { HostLinkState } from '@koda/contracts/views/hosts';
import type { MockContext } from '../handlers/types';
import { ALIASES, peerAt, type Peer } from './peer';
import type { MockHost } from './state';

/** How long each part of a connection takes, so that a person sees it. */
export const STEP_MS = 250;
/** A one-time code of the demo is asked for this long. */
const PROMPT_MS = 5 * 60_000;

export const wait = (ctx: Pick<MockContext, 'kernel'>, ms = STEP_MS) =>
  new Promise<void>((resolve) => {
    ctx.kernel.timers.setTimeout(resolve, ms);
  });

export const addressOf = (host: Pick<MockHost, 'address' | 'sshConfigAlias'>): string =>
  host.address ?? ALIASES.find(({ alias }) => alias === host.sshConfigAlias)?.hostName ?? '';
export const peerOf = (host: Pick<MockHost, 'address' | 'sshConfigAlias'>): Peer =>
  peerAt(addressOf(host));

type Failure = { state: HostLinkState; error: KodaErrorCode };

/** One attempt, as the table of L24b §4.1 has it. It ends in a state that somebody has to answer. */
export async function connect(ctx: MockContext, host: MockHost): Promise<void> {
  const { hosts } = ctx.state;
  const { link } = host;
  if (link.state === 'online') return;
  // Only the comparison of both keys leads out of here.
  if (link.state === 'blocked') throw new KodaError('host.key_mismatch');
  link.attempt += 1;
  const mine = link.attempt;
  const go = (state: HostLinkState) => {
    if (link.attempt !== mine) throw new KodaError('rpc.cancelled');
    link.state = state;
    delete link.error;
    hosts.changed(host.id);
  };
  const end = ({ state, error }: Failure): never => {
    go(state);
    link.error = error;
    hosts.changed(host.id);
    throw new KodaError(error);
  };
  const peer = peerOf(host);

  go('connecting');
  await wait(ctx);
  if (host.proxyCommand && !host.proxyCommand.confirmed)
    end({ state: 'needs_user', error: 'host.proxy_command_unconfirmed' });
  if (peer.failure?.at === 'tcp') end({ state: 'backoff', error: peer.failure.code });
  if (host.jumpHostId) {
    const jump = hosts.get(host.jumpHostId);
    if (jump.link.state !== 'online') end({ state: 'backoff', error: 'host.unreachable' });
  }
  go('verifying');
  await wait(ctx);
  if (link.attempt !== mine) throw new KodaError('rpc.cancelled');
  link.shownKey = peer.key;
  if (!host.hostKey) end({ state: 'awaiting_trust', error: 'host.untrusted_key' });
  if (host.hostKey?.sha256 !== peer.key.sha256)
    end({ state: 'blocked', error: 'host.key_mismatch' });
  go('authenticating');
  await wait(ctx);
  if (host.auth === 'password' && !host.secretStored)
    end({ state: 'needs_user', error: 'host.secret_missing' });
  if (peer.failure) end({ state: 'failed', error: peer.failure.code });
  if (peer.asksCode && !(await askCode(ctx, host)))
    end({ state: 'needs_user', error: 'host.auth_interactive_required' });
  // Another machine than the one that has the Koda of this desktop (L24b §5.23.1).
  const kept = host.autonomyOn || ctx.state.installs.status(host.id).length > 0;
  const elsewhere = host.corePlace !== undefined && host.corePlace !== peer.key.sha256;
  if (elsewhere && (kept || host.cleanupPending)) {
    if (host.cleanupPending) host.cleanupError = { code: 'host.place_changed' };
    end({ state: 'needs_user', error: 'host.place_changed' });
  }
  if (host.cleanupError?.code === 'host.place_changed') delete host.cleanupError;
  go('online');
  // Koda leaves a host that works over SSH only.
  if (host.mode === 'agentless') host.core = { state: 'none' };
  host.capabilities = { ...peer.capabilities, probedAt: ctx.kernel.iso() };
  host.lastSeenAt = ctx.kernel.iso();
  hosts.changed(host.id);
}

/** True when the window that connects gave an answer. */
function askCode(ctx: MockContext, host: MockHost): Promise<boolean> {
  const { kernel, clientId, state } = ctx;
  const formId = kernel.newId('sfm');
  const fields = [{ name: 'answer1', label: 'Verification code:', echo: false }];
  return new Promise((resolve) => {
    const close = (ok: boolean) => {
      if (host.link.prompt?.formId !== formId) return;
      delete host.link.prompt;
      state.providers.forms.delete(formId);
      state.hosts.changed(host.id);
      resolve(ok);
    };
    state.providers.forms.set(formId, {
      id: formId,
      clientId,
      kind: 'host',
      targetId: host.id,
      purpose: 'secure_form.purpose.host_question',
      secretFields: ['answer1'],
      fieldNames: ['answer1'],
      state: 'pending',
      expiresAt: kernel.now() + PROMPT_MS,
      hint: null,
      outcome: null,
      claimed: false,
      onSubmit: () => close(true),
    });
    host.link.prompt = {
      formId,
      hostId: host.id,
      instructions: 'This host asks for a second factor.',
      fields,
      expiresAt: new Date(kernel.now() + PROMPT_MS).toISOString(),
      clientId,
      withdraw: () => close(false),
    };
    kernel.timers.setTimeout(() => close(false), PROMPT_MS);
    ctx.signal?.addEventListener('abort', () => close(false), { once: true });
    state.hosts.changed(host.id);
  });
}

/** States that a disconnection or an edit does not end (L24b §4.1). */
const STAYS = {
  disconnect: ['blocked', 'failed', 'needs_user'],
  edited: ['blocked'],
  removed: [],
} as const satisfies Record<string, readonly HostLinkState[]>;

/** Ends the link and whatever is on its way. */
export function drop(ctx: Pick<MockContext, 'state'>, host: MockHost, why: keyof typeof STAYS) {
  const { link } = host;
  link.attempt += 1;
  link.prompt?.withdraw();
  if (why === 'edited') delete link.shownKey;
  const looksAgain = why === 'disconnect' && link.error === 'host.place_changed';
  if (!looksAgain && (STAYS[why] as readonly HostLinkState[]).includes(link.state)) return;
  link.state = 'idle';
  delete link.error;
  for (const forward of ctx.state.hosts.forwards.values())
    if (forward.hostId === host.id) forward.state = 'closed';
}
