import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { KodaError } from '../kernel';
import { FakeClock } from '../kernel/clock';
import { PATH_GRANT_TTL_MS, createPathGrants } from './path-grants';

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof KodaError) return error.code;
    throw error;
  }
  return 'ok';
}

describe('path grants (L03 §5.8)', () => {
  const target = { path: '/home/ada/notes.md', kind: 'file' as const };

  it('L03 AC 27: uses the identity observed on issue even if the drop owner reuses its object', () => {
    const grants = createPathGrants({ clock: new FakeClock(), random: randomBytes });
    const identity = { dev: 1, ino: 3, size: 123, mtimeMs: 768.25 };
    const [token = ''] = grants.grant([{ ...target, identity }], 'client-a');
    identity.ino = 4;
    expect(grants.redeem(token, 'client-a')).toEqual({
      ...target,
      identity: { ...identity, ino: 3 },
    });
  });

  it('L03 AC 27: a token is single-use', () => {
    const grants = createPathGrants({ clock: new FakeClock(), random: randomBytes });
    const [token = ''] = grants.grant([target], 'client-a');
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(grants.redeem(token, 'client-a')).toEqual(target);
    expect(codeOf(() => grants.redeem(token, 'client-a'))).toBe('path.grant_invalid');
  });

  it('L03 AC 27: a token is bound to its client (and survives a wrong-client attempt)', () => {
    const grants = createPathGrants({ clock: new FakeClock(), random: randomBytes });
    const [token = ''] = grants.grant([target], 'client-a');
    expect(codeOf(() => grants.redeem(token, 'client-b'))).toBe('path.grant_invalid');
    expect(grants.redeem(token, 'client-a')).toEqual(target);
  });

  it('L03 AC 27: a token is rejected after 10 minutes, and a path never granted cannot be redeemed', () => {
    const clock = new FakeClock();
    const grants = createPathGrants({ clock, random: randomBytes });
    const [token = ''] = grants.grant([target], 'client-a');
    clock.advance(PATH_GRANT_TTL_MS);
    expect(codeOf(() => grants.redeem(token, 'client-a'))).toBe('path.grant_invalid');
    expect(codeOf(() => grants.redeem('/home/ada/.ssh/id_ed25519', 'client-a'))).toBe(
      'path.grant_invalid',
    );
    expect(codeOf(() => grants.redeem('A'.repeat(22), 'client-a'))).toBe('path.grant_invalid');
  });
});
