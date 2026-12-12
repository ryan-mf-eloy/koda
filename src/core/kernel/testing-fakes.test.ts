import { describe, expect, it } from 'vitest';
import { FakeClock } from './clock';
import { fakeAnchor, fakeSandbox } from './testing';

describe('M3 kernel fakes', () => {
  it('fakeSandbox records profiles and never confines', () => {
    const sandbox = fakeSandbox();
    expect(sandbox.wrap('ls', ['-la'], { writeRoots: ['/w'] })).toEqual({
      command: 'ls',
      args: ['-la'],
    });
    expect(sandbox.profiles).toHaveLength(1);
    expect(fakeSandbox('unavailable').wrap('ls', [], {})).toBeNull();
  });

  it('fakeAnchor stores the anchor, or answers unsupported off macOS', async () => {
    const anchor = fakeAnchor();
    expect(await anchor.write('h1')).toEqual({ ok: true });
    expect(await anchor.read()).toEqual({ anchor: 'h1' });
    expect(await fakeAnchor({ supported: false }).read()).toEqual({ unsupported: true });
  });

  it('fakeAnchor waits on the fake clock when slow', async () => {
    const clock = new FakeClock();
    const anchor = fakeAnchor({ delayMs: 50, clock });
    let done = false;
    const write = anchor.write('h').then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    clock.advance(50);
    await write;
    expect(anchor.value).toBe('h');
  });
});
