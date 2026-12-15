import { fail, optionalKey, result, str } from '../kernel';
import type { MockHandlers } from './types';

/** Shortest passphrase the vault accepts (L03 §5.1). */
const PASSPHRASE_MIN = 12;

/** `vault.status` / `vault.setup` (L03 §3), enough for onboarding's vault branch (L26 §4.1). */
export const vaultHandlers: MockHandlers = {
  'vault.status': (_input, ctx) => ({
    state: ctx.state.vault.state,
    method: ctx.state.vault.method,
    backend: ctx.state.vault.state === 'unavailable' ? null : 'mock',
    recoverySet: false,
    keyCreatedAt: null,
  }),
  'vault.setup': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'vault.setup', () => {
      const method = str(input, 'method');
      if (method === 'safe-storage' && ctx.state.vault.state === 'unavailable')
        fail('vault.unavailable');
      if (method === 'passphrase' && str(input, 'passphrase').length < PASSPHRASE_MIN)
        fail('vault.weak_passphrase');
      // Like the Core: a safe-storage setup of a vault already unlocked that way changes nothing.
      if (
        ctx.state.vault.state === 'unlocked' &&
        method === 'safe-storage' &&
        ctx.state.vault.method === method
      )
        return result({ ok: true }, ctx.kernel.head);
      ctx.state.vault = { state: 'unlocked', method };
      return result({ ok: true }, ctx.kernel.change('vault', null));
    }),
};
