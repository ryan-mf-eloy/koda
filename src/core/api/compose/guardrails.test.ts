import { afterEach, describe, expect, it } from 'vitest';
import { migratedTestDb, type MigratedTestDb } from '../../db/testing';
import { coveredRowsOf, runFactsOverDb } from './guardrails';
import type { Kernel } from './types';

describe('guardrails wiring (M3 step 6, package G)', () => {
  let t: MigratedTestDb | undefined;
  afterEach(() => t?.close());

  it('reads run facts against the real schema and answers null for unknown ids', () => {
    t = migratedTestDb();
    const facts = runFactsOverDb({ db: t.db } as unknown as Kernel);
    expect(facts.forRun('run_01J0000000000000000000000A')).toBeNull();
    expect(facts.forSession('ses_01J0000000000000000000000A')).toBeNull();
    expect(facts.agentRuntime('agt_01J0000000000000000000000A')).toBeUndefined();
  });

  it('fails closed when the vault cannot verify or sign', async () => {
    const throwing = () => {
      throw new Error('not yet');
    };
    const covered = coveredRowsOf(
      {
        state: () => 'unlocked',
        prepareCovered: () => Promise.reject(new Error('not yet')),
        rowMac: throwing,
        verifyRowMac: throwing,
      } as never,
      {
        verifyStored: () => false,
        signStored: throwing,
      } as never,
    );
    expect(covered.unlocked()).toBe(true);
    expect(covered.verify('guardrail_rules', 'rul_x', Buffer.from('[]'), 'mac')).toBe(false);
    expect(() =>
      covered.sign('guardrail_rules', 'rul_x', Buffer.from('[]'), {} as never, {}),
    ).toThrow();
    await expect(covered.prepare([])).rejects.toThrow('not yet');
  });
});
