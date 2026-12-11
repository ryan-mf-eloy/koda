import { describe, expect, it } from 'vitest';
import { CONTRACT_VERSION, isContractCompatible } from './version';

describe('contract version', () => {
  it('is semver', () => {
    expect(CONTRACT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('requires the same minor before 1.0 and the same major after', () => {
    expect(isContractCompatible('0.1.0', '0.1.7')).toBe(true);
    expect(isContractCompatible('0.1.0', '0.2.0')).toBe(false);
    expect(isContractCompatible('1.2.0', '1.9.3')).toBe(true);
    expect(isContractCompatible('1.2.0', '2.0.0')).toBe(false);
    expect(isContractCompatible('1.0.0', 'garbage')).toBe(false);
  });
});
