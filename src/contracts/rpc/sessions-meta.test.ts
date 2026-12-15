import { describe, expect, it } from 'vitest';
import { rewindAccessFor } from './sessions-meta';

/**
 * L06 AC 56 (access half): `sessions.rewind` with `files: 'restore'` needs an approval from a
 * device (`remote-with-approval`, refused until device approvals land at M10, Q7); with
 * `files: 'keep'` a device may call it. The `conversations.update` widening half is covered by
 * `routes/conversations.test.ts` (L06 AC 31).
 */
describe('sessions.rewind access (L06 AC 56)', () => {
  const access = (files: 'restore' | 'keep') =>
    (rewindAccessFor as (input: unknown, stored: unknown, principal: unknown) => string)(
      { conversationId: 'cnv_x', toMessageId: 'msg_x', files },
      undefined,
      'device:dev_x',
    );

  it('L06 AC 56: restore needs an approval from a device; keep does not', () => {
    expect(access('restore')).toBe('remote-with-approval');
    expect(access('keep')).toBe('remote-allowed');
  });
});
