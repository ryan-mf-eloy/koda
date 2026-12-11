import { describe, expect, it } from 'vitest';
import { FakeClock } from './clock';
import { createLogger, memorySink } from './logger';

describe('logger', () => {
  it('writes structured records at or above the level, with child bindings', () => {
    const sink = memorySink();
    const log = createLogger({ clock: new FakeClock(0), sinks: [sink], level: 'info' });
    log.debug('hidden');
    log.child({ module: 'db' }).info('opened', { ms: 3 });
    expect(sink.records).toEqual([
      { module: 'db', ms: 3, at: '1970-01-01T00:00:00.000Z', level: 'info', msg: 'opened' },
    ]);
  });

  it('redacts secret-looking keys and token formats before any sink sees them', () => {
    const sink = memorySink();
    const log = createLogger({ clock: new FakeClock(0), sinks: [sink] });
    log.warn('used sk-abcdefghijklmnop', {
      apiKey: 'sk-live-123',
      nested: { password: 'hunter2', note: 'token ghp_aaaaaaaaaaaaaaaaaaaaaaaaa here' },
    });
    const text = JSON.stringify(sink.records);
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('sk-live-123');
    expect(text).not.toContain('sk-abcdefghijklmnop');
    expect(text).not.toContain('ghp_aaaa');
    expect(sink.records[0]?.['nested']).toEqual({
      password: '[redacted]',
      note: 'token [redacted] here',
    });
  });

  it('accepts a custom redaction hook', () => {
    const sink = memorySink();
    const log = createLogger({
      clock: new FakeClock(0),
      sinks: [sink],
      redact: (r) => ({ ...r, msg: 'x' }),
    });
    log.error('secret text');
    expect(sink.records[0]?.msg).toBe('x');
  });

  it('serialises errors', () => {
    const sink = memorySink();
    createLogger({ clock: new FakeClock(0), sinks: [sink] }).error('failed', {
      error: new Error('boom'),
    });
    expect(sink.records[0]?.['error']).toMatchObject({ name: 'Error', message: 'boom' });
  });
});
