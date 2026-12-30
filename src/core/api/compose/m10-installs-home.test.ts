import { describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import {
  fire,
  firedBy,
  give,
  HOUR,
  optIn,
  type Pair,
  runsHere,
  together,
} from './m10-autonomy-fixture';
import { calls, homeOf, teamOf, workersOf } from './m10-home-fixture';
import { mirrorPair, said } from './m10-mirror-fixture';

/** What an automation on a host asks of this desktop, which may be away (L24b §5.19, §5.32). */

const TIME = { timeout: 60_000 };
const pair = mirrorPair(() => startFakeProviderServer([...defaultRoutes]));

/** A second agent, which the words of the automation name. */
async function asksSol(h: Pair) {
  const { target } = await teamOf(h);
  await optIn(h);
  const { id } = await give(h, { prompt: 'Ask @Sol to look for the colour.' });
  return { target, id, home: homeOf(h), workers: workersOf(h) };
}
const asks = (target: string, more: object = {}) =>
  calls(['delegate', { agent_id: target, instruction: 'Look for the colour.', ...more }]);

describe.skipIf(process.platform === 'win32')('an automation that asks from a host', TIME, () => {
  it('L24b AC 54: an agent that came with the install works at once while nobody can be asked', async () => {
    const h = await pair();
    const { target, id, home, workers } = await asksSol(h);
    await h.load([asks(target), said('It is green'), said('Thanks')]);
    await h.away();
    const [{ run_id: runId } = {}] = await fire(h, id, 1);
    const [call] = home.results(runId!);
    expect(call).toMatchObject({ tool: 'delegate', status: 'done' });
    expect(call!.text).toContain('It is green');
    expect(home.waiting()).toEqual([]);
    const same = { agent_id: target, parent_run_id: runId, root_run_id: runId, depth: 1 };
    const [there] = workers.there();
    expect(there).toMatchObject({ ...same, name: 'Sol', state: 'finished', detached: 0 });

    await h.back();
    await h
      .until(() => workers.here())
      .toMatchObject([
        { ...same, run_id: there!.run_id, name: 'Sol', state: 'finished', summary: 'It is green' },
      ]);
    const [here] = workers.here();
    expect(
      home.one('select kind, state, grants_run_id from host_runs where run_id = ?', here!.run_id),
    ).toEqual({ kind: 'worker', state: 'ended', grants_run_id: here!.run_id });
    expect(
      home.one(
        'select agent_id, principal from runs r, (select initiating_principal as principal from runs where id = ?) where id = ?',
        here!.run_id,
        here!.run_id,
      ),
    ).toEqual({ agent_id: target, principal: `agent:${h.agentId}` });
    expect(runsHere(h, id)).toMatchObject([{ status: 'success', run: 'completed' }]);
  });

  it('L24b AC 54: with a link the desktop starts that agent, and only once', async () => {
    const h = await pair();
    const { target, id, home, workers } = await asksSol(h);
    await h.load([asks(target), said('It is green'), said('Thanks')]);
    await together(h, HOUR);
    const [{ run_id: runId } = {}] = firedBy(h, id);
    await h.until(() => workers.owed()).toMatchObject([{ state: 'delivered', detached: 0 }]);
    expect(home.results(runId!)).toMatchObject([{ tool: 'delegate', status: 'done' }]);
    expect(home.results(runId!)[0]!.text).toContain('It is green');
    await h.until(() => workers.here().map(({ state }) => state)).toEqual(['finished']);
    expect(workers.here()).toMatchObject([{ agent_id: target, parent_run_id: runId }]);
    expect(workers.there().map(({ run_id: at }) => at)).toEqual([workers.here()[0]!.run_id]);
  });
});
