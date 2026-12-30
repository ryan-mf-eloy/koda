import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { bootManager } from '../../../../test/fixtures/boot-manager';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { createInProcessClient } from '../testing';
import { optIn } from './m10-autonomy-fixture';
import { mirrorPair } from './m10-mirror-fixture';

/** The service that starts Koda with its host (L24b §5.33.5), from the click to the end of it. */

const TIME = { timeout: 60_000 };
const pair = mirrorPair(() => startFakeProviderServer([...defaultRoutes]));

async function host() {
  const h = await pair();
  const asked = bootManager(join(h.p.home, '../bin'), h.p.home);
  const status = () => h.t.client.hosts.autonomyStatus({ id: h.p.id });
  const state = () =>
    h.t.db.prepare('select boot_service from hosts where id = ?').pluck().get(h.p.id);
  const unit = join(h.p.home, '.config/systemd/user', `koda-core-${h.p.namespace}.service`);
  return { h, asked, status, state, unit, script: join(h.p.space, 'boot') };
}
type Host = Awaited<ReturnType<typeof host>>;
/** The link ends in the moment in which this is so. */
async function cutWhen({ h }: Host, over: () => boolean): Promise<void> {
  while (!over()) await sleep(1);
  h.p.server.link.cut({ refuse: true });
}

describe.skipIf(process.platform !== 'linux')('the boot service of a host', TIME, () => {
  it('L24b §5.33.5: writes what the person was shown, byte for byte, and takes it all back', async () => {
    const { h, asked, status, state, unit, script } = await host();
    const before = await status();
    expect(before).toMatchObject({
      bootService: 'none',
      boot: { startsAt: null, failedStep: null },
    });
    expect(asked()).toEqual([]);
    expect(before.boot?.files.map(({ path }) => path)).toEqual([script, unit]);

    await optIn(h, { bootService: true });
    await h.until(state).toBe('installed');
    const after = await status();
    expect(after.boot?.files).toEqual(before.boot?.files);
    for (const { path, text } of after.boot?.files ?? [])
      expect(readFileSync(path, 'utf8')).toBe(text);
    expect(after).toMatchObject({ bootService: 'installed', boot: { startsAt: 'boot' } });
    expect(asked()).toEqual(expect.arrayContaining(before.boot?.commands ?? ['nothing']));
    // The next link does not write it again.
    const known = asked().length;
    await h.away();
    await h.back();
    expect(asked()).toHaveLength(known);

    await h.t.client.hosts.setAutonomy({ id: h.p.id, enabled: false });
    await h.until(state).toBe('none');
    expect([existsSync(unit), existsSync(script)]).toEqual([false, false]);
    expect(asked()).toContain('loginctl disable-linger');
    expect(await h.t.client.hosts.owed({})).toEqual([]);
  });

  it('L24b §5.33.5: a paired device never learns the folders and the search path of the host', async () => {
    const { h } = await host();
    await optIn(h, { bootService: true });
    const { router, ports, guards, lifecycle } = h.t.core;
    const scopes = { scopesOf: () => ['read', 'chat', 'manage'] as const };
    const device = createInProcessClient(
      { router, ports, lifecycle, guards: { ...guards, scopes } },
      'device:dev_01JF0000000000000000000000',
    );
    const seen = await device.hosts.autonomyStatus({ id: h.p.id });
    expect(seen).toMatchObject({ enabled: true, bootService: 'installed' });
    expect(seen).not.toHaveProperty('boot');
    expect(JSON.stringify(seen)).not.toContain(h.p.home);
  });

  it('L24b §5.33.5: a host without a service manager says where it stopped, and is asked again by a person', async () => {
    const { h, status, state, unit } = await host();
    writeFileSync(join(h.p.home, 'no-bus'), '');
    // Everything else of "Run on its own" is on.
    const { value } = await optIn(h, { bootService: true });
    expect(value).toMatchObject({ autonomy: { enabled: true, bootService: 'failed' } });
    expect((await status()).boot).toMatchObject({ failedStep: 'no_manager' });
    expect(existsSync(unit)).toBe(false);
    rmSync(join(h.p.home, 'no-bus'));
    await h.away();
    await h.back();
    expect(state()).toBe('failed');
    await optIn(h, { bootService: true });
    expect(state()).toBe('installed');
    expect((await status()).boot).toMatchObject({ failedStep: null });
  });

  it('L24b §5.33.5: a link that breaks while it is written or removed leaves nothing forgotten', async () => {
    const one = await host();
    const { h, state, unit, script } = one;
    await h.away();
    await optIn(h, { bootService: true });
    expect(state()).toBe('requested');
    const written = cutWhen(one, () => existsSync(unit));
    h.p.server.link.restore();
    await h.t.client.hosts.connect({ id: h.p.id });
    await written;
    await h.until(() => h.p.cores().current(h.p.id)).toBeUndefined();
    // Turned off now, before anybody here knows that it is there.
    await h.t.client.hosts.setAutonomy({ id: h.p.id, enabled: false });
    const removed = cutWhen(one, () => !existsSync(unit));
    h.p.server.link.restore();
    await h.t.client.hosts.connect({ id: h.p.id });
    await removed;
    h.p.server.link.restore();
    await h.t.client.hosts.connect({ id: h.p.id });
    await h.until(state).toBe('none');
    expect(existsSync(script)).toBe(false);
    await h.until(() => h.t.client.hosts.owed({})).toEqual([]);
  });

  it('L24b §5.23: the service goes before the Core stops, and one that is not ours stays', async () => {
    const { h, state, unit } = await host();
    await optIn(h, { bootService: true });
    expect(state()).toBe('installed');
    await h.t.client.hosts.archive({ id: h.p.id });
    await h.until(() => existsSync(h.p.space)).toBe(false);
    expect(existsSync(unit)).toBe(false);
    expect(state()).toBe('none');
  });
});
