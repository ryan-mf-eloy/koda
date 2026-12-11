import { fail, fixtureId, str } from '../kernel';
import type { MockCredential } from '../providers-state';
import type { MockContext, MockHandlers } from './types';

/**
 * `secrets.list` and `secrets.reveal` (L03 §3, §5.3) for the provider keys of the web mock. The
 * mock never stores a typed key (the Secure Form keeps its hint only), so the vault it lists is the
 * api-key credentials, and a reveal answers the **fixture key**: a stable stand-in with the same
 * prefix and last four characters as the hint. There is no native dialog in a browser tab; the
 * desktop Core asks main for one (`os.confirm`) before it answers.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** The vault entry id of a credential's key. */
export function secretIdOf(credentialId: string): `sec_${string}` {
  return fixtureId('sec', credentialId);
}

/** A stand-in key for a masked hint (`sk-ant-…4f2a` → `sk-ant-<32 chars>4f2a`). */
export function fixtureKey(masked: string): string {
  const [head = '', tail = ''] = masked.split('…');
  let seed = 0x811c9dc5;
  for (let index = 0; index < masked.length; index += 1) {
    seed ^= masked.charCodeAt(index);
    seed = Math.imul(seed, 0x01000193) >>> 0;
  }
  let middle = '';
  for (let index = 0; index < 32; index += 1) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    middle += ALPHABET[seed % ALPHABET.length];
  }
  return `${head}${middle}${tail}`;
}

function keyed(ctx: MockContext): MockCredential[] {
  return ctx.state.providers.credentials.filter(
    (row) => row.kind === 'api-key' && row.masked !== null,
  );
}

export const secretRevealHandlers: MockHandlers = {
  'secrets.list': (input, ctx) => {
    const ownerKind = typeof input.ownerKind === 'string' ? input.ownerKind : undefined;
    const ownerId = typeof input.ownerId === 'string' ? input.ownerId : undefined;
    if (ownerKind !== undefined && ownerKind !== 'provider') return { items: [], nextCursor: null };
    const items = keyed(ctx)
      .filter((row) => ownerId === undefined || row.id === ownerId)
      .map((row) => ({
        id: secretIdOf(row.id),
        kind: 'api-key' as const,
        label: row.label,
        hint: row.masked,
        ownerKind: 'provider' as const,
        ownerId: row.id,
        allowedOrigins: null,
        requestedByAgent: null,
        status: 'ok' as const,
        revealable: true,
        expiresAt: null,
        lastUsedAt: null,
        updatedAt: ctx.kernel.iso(),
        rev: 1,
      }));
    return { items, nextCursor: null };
  },
  'secrets.reveal': (input, ctx) => {
    const id = str(input, 'id');
    const row = keyed(ctx).find((candidate) => secretIdOf(candidate.id) === id);
    if (!row?.masked) fail('secret.not_found', id);
    return { value: { value: fixtureKey(row.masked) }, changeSeq: ctx.kernel.head };
  },
};
