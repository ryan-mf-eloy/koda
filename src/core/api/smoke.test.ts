import { expect, it } from 'vitest';
import { sandboxVerdict } from './smoke';

const unavailable = (reason: 'userns_restricted' | 'helper_failed' | 'rg_missing') => ({
  status: 'unavailable' as const,
  reason,
  reasonKey: `guardrails.sandbox.reason.${reason}`,
});

it('L29 AC 2: the smoke run says that a system allows no sandbox and does not fail for it', () => {
  expect(sandboxVerdict(unavailable('userns_restricted'))).toBe('unavailable: userns_restricted');
  expect(sandboxVerdict({ status: 'active', reason: null, reasonKey: null })).toBe('active');
});

it('L29 AC 2: the smoke run fails for a sandbox whose files in the package do not start', () => {
  expect(() => sandboxVerdict({ ...unavailable('helper_failed'), detail: 'bwrap: x' })).toThrow(
    'helper_failed: bwrap: x',
  );
  expect(() => sandboxVerdict(unavailable('rg_missing'))).toThrow('rg_missing');
});
