import { describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { createInProcessClient } from '../testing';
import { quiet, startedBy } from './m10-alone-fixture';
import { give, HOUR, onTheHour, optIn, pass, type Pair } from './m10-autonomy-fixture';
import { mirrorPair, said } from './m10-mirror-fixture';

/**
 * A paired device may engage the kill switch of a host and cannot release it (L24b §5.18.1). Only a
 * person at the desktop does (§5.26).
 */

const TIME = { timeout: 90_000 };
const pair = mirrorPair(() => startFakeProviderServer([...defaultRoutes]));
const engaged = (h: Pair) =>
  h.host.prepare('select kill_engaged from guardrail_state').pluck().get() === 1;
/** What `guardrails.engageKillSwitch` of a paired device does in the room of the host. */
const byDevice = (h: Pair) => createInProcessClient(h.p.host.core).guardrails.engageKillSwitch({});
const card = async (h: Pair) =>
  (await h.t.client.hosts.list({})).find(({ id }) => id === h.p.id)?.killSwitchOn;
const calls = (h: Pair, path: string) => h.linkCalls().filter((one) => one === path).length;
const release = (h: Pair) => h.t.client.guardrails.releaseKillSwitch({ confirm: true });
const START = 'hostlink.runs.start';

describe.skipIf(process.platform === 'win32')('the kill switch of a host itself', TIME, () => {
  it('R5430: engaged on the host while it is alone, it stays engaged when the desktop comes back', async () => {
    const h = await pair();
    await optIn(h);
    const { id } = await give(h);
    await h.load(Array.from({ length: 4 }, () => said('Quiet')));
    await h.away();
    await byDevice(h);
    await quiet(h, id, 2 * HOUR);
    h.t.clock.sleep(h.p.host.clock.now() - h.t.clock.now());
    await h.back();
    await h.until(() => h.linkCalls()).toContain('hostlink.automations.reconcile');
    // Nobody at the desktop released anything, and it shows what it found.
    expect(engaged(h)).toBe(true);
    expect(calls(h, 'hostlink.killSwitch')).toBe(0);
    expect(await card(h)).toBe(true);
    await h.away();
    await quiet(h, id, 2 * HOUR);
    expect(startedBy(h, id)).toHaveLength(0);
  });

  it('R5430: the release at the desktop ends it, though the switch of the desktop is off', async () => {
    const h = await pair();
    await optIn(h);
    const { id } = await give(h);
    await h.load(Array.from({ length: 4 }, () => said('Quiet')));
    await byDevice(h);
    // A linked host says so at once.
    await h.until(() => card(h)).toBe(true);
    await release(h);
    await h.until(() => engaged(h)).toBe(false);
    await h.until(() => card(h)).toBeUndefined();
    await onTheHour(h, id);
  });

  it('R5430: a release while the host is away is owed, and done with the next link', async () => {
    const h = await pair();
    await byDevice(h);
    await h.until(() => card(h)).toBe(true);
    await h.away();
    await release(h);
    const { owedOnHosts } = (await h.t.client.status.snapshot({})).guardrails;
    expect(owedOnHosts).toMatchObject([{ hostId: h.p.id, what: 'control', count: 1 }]);
    expect(engaged(h)).toBe(true);
    await h.back();
    expect(engaged(h)).toBe(false);
    expect(await card(h)).toBeUndefined();
  });

  it('R5430: the desktop engages and releases its own switch, and a host that had one goes with it', async () => {
    const h = await pair();
    await byDevice(h);
    await h.until(() => card(h)).toBe(true);
    await h.t.client.guardrails.engageKillSwitch({});
    await release(h);
    await h.until(() => engaged(h)).toBe(false);
  });

  it('R5431: a run that the switch of the host refuses is paused here, and not asked for again', async () => {
    const h = await pair();
    await h.load([said('Back at work')]);
    const conversationId = await h.talk();
    // The host says it with its refusal, before its stream does.
    await byDevice(h);
    const { runId } = await h.send(conversationId, 'Work');
    await h.until(() => h.run(runId)).toMatchObject({ status: 'paused' });
    expect(await card(h)).toBe(true);
    const asked = calls(h, START);
    expect(asked).toBeLessThanOrEqual(1);
    h.t.clock.advance(20_000);
    await pass(h, 20_000, 10_000);
    const more = await h.talk('Another');
    const next = await h.send(more, 'New');
    await h.until(() => h.run(next.runId)).toMatchObject({ status: 'paused' });
    expect(calls(h, START)).toBe(asked);
    // It does not go on under the switch, whatever a person asks for.
    await expect(h.t.client.runs.resume({ runId })).rejects.toMatchObject({
      code: 'guardrail.killed',
    });
    expect(h.run(runId)).toMatchObject({ status: 'paused' });

    await release(h);
    await h.until(() => engaged(h)).toBe(false);
    // The release resumes nothing. The person does.
    expect(h.run(runId)).toMatchObject({ status: 'paused' });
    await h.t.client.runs.resume({ runId });
    await h.until(() => h.run(runId)).toMatchObject({ status: 'completed' });
  });
});
