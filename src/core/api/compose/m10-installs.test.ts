import { describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { fire } from './m10-autonomy-fixture';
import { installed, installRow, runsHere } from './m10-installs-fixture';
import { mirrorPair, said } from './m10-mirror-fixture';

/** Automations of this desktop that a host fires (L24b §4.8, §5.33.4). */

const TIME = { timeout: 30_000 };
const pair = mirrorPair(() => startFakeProviderServer([...defaultRoutes]));

describe.skipIf(process.platform === 'win32')('an automation on a host', TIME, () => {
  it('fires there with the desktop away, and its runs come back', async () => {
    const h = await pair();
    const id = await installed(h);
    await h.load([said('All quiet'), said('Still quiet')]);
    await h.away();
    await fire(h, id, 2);
    expect(runsHere(h, id)).toEqual([]);
    await h.back();
    await h.until(() => runsHere(h, id).length).toBe(2);
    expect(runsHere(h, id)).toMatchObject([
      { status: 'success', origin: 'host', host_id: h.p.id, run: 'completed', kind: 'autonomous' },
      { status: 'success', origin: 'host', host_id: h.p.id, run: 'completed', kind: 'autonomous' },
    ]);
    expect(installRow(h, id)).toMatchObject({ state: 'installed', owed_at: null });
  });
});
