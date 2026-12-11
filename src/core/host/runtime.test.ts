import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createLogger, FakeClock } from '../kernel';
import { tempDir } from '../kernel/testing';
import { dailyFileSink, networkFromEnv } from './runtime';

describe('daily log file (L01 §2)', () => {
  it('writes each line to the file of its own day, so a Core running past midnight rolls over', () => {
    const dir = tempDir();
    try {
      const clock = new FakeClock(Date.UTC(2026, 0, 1, 23, 59, 59));
      const log = createLogger({ clock, sinks: [dailyFileSink(dir.path)] });
      log.info('before midnight');
      clock.advance(2_000);
      log.info('after midnight');
      expect(readdirSync(dir.path).sort()).toEqual([
        'core-2026-01-01.jsonl',
        'core-2026-01-02.jsonl',
      ]);
      const next = readFileSync(`${dir.path}/core-2026-01-02.jsonl`, 'utf8');
      expect(JSON.parse(next)).toMatchObject({ msg: 'after midnight' });
    } finally {
      dir.cleanup();
    }
  });
});

describe('network settings from the environment', () => {
  it('reads the proxy in either case and the test base only in test builds', () => {
    const env = {
      https_proxy: 'http://proxy.local:3128',
      NO_PROXY: 'internal.example',
      KODA_TEST_PROVIDER_BASE: 'http://127.0.0.1:4010',
    };
    expect(networkFromEnv(env, true)).toEqual({
      proxy: { httpsProxy: 'http://proxy.local:3128', noProxy: 'internal.example' },
      testProviderBase: 'http://127.0.0.1:4010',
    });
    expect(networkFromEnv(env, false)).toEqual({
      proxy: { httpsProxy: 'http://proxy.local:3128', noProxy: 'internal.example' },
    });
    expect(networkFromEnv({ HTTPS_PROXY: '' }, true)).toEqual({
      proxy: { httpsProxy: undefined, noProxy: undefined },
    });
  });
});
