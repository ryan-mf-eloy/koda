import { fail, result, str } from '../kernel';
import { secretRows } from './secrets-reveal';
import type { MockContext, MockHandlers } from './types';

const PASSPHRASE_MIN = 12;

// An in-memory verifier only. A browser without SubtleCrypto can show onboarding, but cannot
// verify a re-key. The mock never retains a passphrase or generates encryption keys.
function verifier(value: string): Promise<ArrayBuffer> {
  const normalized = value.normalize('NFC');
  if ([...normalized].length < PASSPHRASE_MIN) fail('vault.weak_passphrase');
  return digest(normalized);
}

function digest(value: string): Promise<ArrayBuffer> {
  const bytes = new TextEncoder().encode(value);
  const check = globalThis.crypto?.subtle?.digest('SHA-256', bytes);
  bytes.fill(0);
  return check ?? Promise.resolve(new ArrayBuffer(0));
}

async function verify(check: Promise<ArrayBuffer> | null, value: unknown) {
  if (!check || typeof value !== 'string') fail('rpc.invalid_input');
  const expected = new Uint8Array(await check);
  if (!expected.length) fail('vault.unavailable');
  const actual = new Uint8Array(await digest(value.normalize('NFC')));
  if (expected.some((byte, i) => byte !== actual[i])) fail('vault.wrong_passphrase');
}

async function rekey(input: Record<string, unknown>, ctx: MockContext) {
  const { state, kernel } = ctx;
  if (state.vault.state !== 'unlocked') fail('vault.locked');
  if (state.vault.method === 'passphrase' && input.passphrase === undefined)
    fail('rpc.invalid_input');
  if (state.recoveryCheck && !input.dropRecovery && input.recoveryPassphrase === undefined)
    fail('rpc.invalid_input');
  if (state.vault.method === 'passphrase') await verify(state.passphraseCheck, input.passphrase);
  if (typeof input.recoveryPassphrase === 'string') {
    if (state.recoveryCheck) await verify(state.recoveryCheck, input.recoveryPassphrase);
    else state.recoveryCheck = verifier(input.recoveryPassphrase);
  }
  if (input.dropRecovery) state.recoveryCheck = null;
  state.keyCreatedAt = kernel.iso();
  const rewrapped = secretRows(ctx).length;
  state.audit('vault.rekeyed', null, null, { rewrapped });
  return result({ ok: true, rewrapped }, kernel.change('vault', null));
}

export const vaultHandlers: MockHandlers = {
  'vault.status': (_input, ctx) => ({
    state: ctx.state.vault.state,
    method: ctx.state.vault.method,
    backend: ctx.state.vault.state === 'unlocked' ? 'mock' : null,
    recoverySet: ctx.state.recoveryCheck !== null,
    keyCreatedAt: ctx.state.keyCreatedAt,
  }),
  'vault.setup': (input, { kernel, state }) => {
    const method = str(input, 'method');
    if (method === 'safe-storage' && state.vault.state === 'unavailable') fail('vault.unavailable');
    if (method === 'safe-storage' && state.vault.method === method)
      return result({ ok: true }, kernel.head);
    state.passphraseCheck = method === 'passphrase' ? verifier(str(input, 'passphrase')) : null;
    state.keyCreatedAt ??= kernel.iso();
    state.vault = { state: 'unlocked', method };
    state.audit('vault.setup', null, null, { method });
    return result({ ok: true }, kernel.change('vault', null));
  },
  'vault.unlock': (_input, { kernel, state }) => {
    if (state.vault.state !== 'unlocked') fail('vault.invalid_state');
    return result({ ok: true }, kernel.head);
  },
  'vault.setRecoveryPassphrase': (input, { kernel, state }) => {
    if (state.vault.state !== 'unlocked') fail('vault.locked');
    state.recoveryCheck = input.remove ? null : verifier(str(input, 'passphrase'));
    state.audit('vault.recovery_changed', null, null, { set: state.recoveryCheck !== null });
    return result({ ok: true }, kernel.change('vault', null));
  },
  'vault.rekey': rekey,
  // A mock workspace is born empty or unlocked and never reads an encrypted file (L03 §4.1).
  'vault.reset': () => fail('vault.invalid_state'),
};
