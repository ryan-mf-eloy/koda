import { describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { upload } from './m4-fixture';
import { awaitStatus } from './m4-knowledge-fixture';
import {
  automation,
  fire,
  firedBy,
  give,
  HOUR,
  install,
  installRow,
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

  const NOTE = { title: 'Colour', content: 'The door is green.', kind: 'fact' } as const;

  it('L24b AC 63: without a link a note waits with how its run was, and a search has what came along', async () => {
    const h = await pair();
    const home = homeOf(h);
    const { memory } = h.t.client;
    const write = (more: object) =>
      memory.create({ ...NOTE, scope: 'agent', agentId: h.agentId, ...more } as never);
    const { value: gate } = await write({ title: 'Gate', content: 'The gate is red.' });
    await write({ title: 'Gate pin', content: 'The gate has a lock.', pinned: true });
    await write({
      title: 'Our gate',
      content: 'The gate of all.',
      scope: 'workspace',
      agentId: undefined,
    });
    const { value: dirty } = await write({ title: 'Gate rumour', content: 'The gate is open.' });
    h.t.db.prepare('update memories set tainted = 1 where id = ?').run(dirty.id);
    await optIn(h);
    const { id } = await give(h, { prompt: 'Look at the gate.' });
    await h.load([
      calls(
        ['remember', NOTE],
        ['memory_search', { query: 'gate' }],
        ['knowledge_search', { query: 'gate' }],
      ),
      said('Done'),
    ]);
    await h.away();
    const [{ run_id: runId } = {}] = await fire(h, id, 1);
    const [kept, found, unknown] = home.results(runId!);
    expect(kept).toMatchObject({ tool: 'remember', status: 'done' });
    expect(JSON.parse(kept!.text)).toMatchObject({ memory_id: null, status: 'deferred' });
    expect(found).toMatchObject({ tool: 'memory_search', status: 'done' });
    const { items } = JSON.parse(found!.text) as { items: { memory_id: string }[] };
    expect(items.map(({ memory_id: at }) => at).sort()).toEqual(
      (await memory.list({ agentId: h.agentId })).items
        .filter(({ title }) => ['Gate', 'Gate pin'].includes(title))
        .map(({ id: at }) => at)
        .sort(),
    );
    expect(unknown).toMatchObject({ status: 'failed', code: 'host.home_unreachable' });
    // The run began with the one that is not pinned.
    const [first] = await h.calls();
    expect(JSON.stringify(first)).toContain(`Recalled memory:\\n- [fact] ${gate.title}`);
    expect(home.onHost(`select tool_name from tool_calls where run_id = '${runId!}'`)).toHaveLength(
      3,
    );
    expect(
      home.onHost(
        `select service, state, taint_state, instruction_source, unattended, chain_depth, mode
           from deferred_home_calls`,
      ),
    ).toEqual([
      {
        ...{ service: 'remember', state: 'pending', taint_state: 'clean' },
        ...{ instruction_source: 'owner', unattended: 1, chain_depth: 0, mode: 'ask' },
      },
    ]);
    expect(home.memories().filter(({ title }) => title === NOTE.title)).toEqual([]);

    await h.back();
    // It asks here for the yes that the note needs, and says it once.
    await h.until(() => home.kept().map(({ outcome }) => outcome)).toEqual(['pending_approval']);
    const pending = { kind: 'memory.write', run_id: runId, state: 'pending' };
    expect(home.approvals()).toMatchObject([pending]);
    await h.away();
    await h.back();
    await h.until(() => home.waiting().map(({ state }) => state)).toEqual(['stored']);
    const [{ id: approvalId } = {}] = home.approvals();
    expect(home.approvals()).toHaveLength(1);
    await h.t.client.approvals.answer({ approvalId: approvalId as never, answer: 'allow-once' });
    await h.until(() => home.kept()).toMatchObject([{ outcome: 'applied' }]);
    expect(home.memories().filter(({ title }) => title === NOTE.title)).toMatchObject([
      { agent_id: h.agentId, status: 'active' },
    ]);
  });

  it('L24b AC 63: the passages that the person let onto hosts are searched there, until the next link says otherwise', async () => {
    const h = await pair();
    const home = homeOf(h);
    const { knowledge, memory } = h.t.client;
    async function file(name: string, text: string) {
      const uploads = [await upload(h.t.client, name, Buffer.from(text))];
      const { value } = await knowledge.addFiles({ agentId: h.agentId, uploads });
      const { id } = value.items[0]!;
      await awaitStatus(h.t, id, 'indexed');
      return id;
    }
    const gates = await file('gates.md', '# Gates\n\nThe north gate opens at seven.');
    await file('secret.md', '# Secret\n\nThe south gate opens at nine.');
    await knowledge.setHostCopy({ id: gates, enabled: true });
    const { value: note } = await memory.create({
      ...{ title: 'Gate', content: 'The gate is red.', kind: 'fact', pinned: false },
      ...{ scope: 'agent', agentId: h.agentId },
    });
    await optIn(h);
    const { id } = await install(h, await automation(h, { prompt: 'When opens the gate?' }), true);
    const look = [
      calls(['knowledge_search', { query: 'gate' }], ['memory_search', { query: 'gate' }]),
      said('At seven'),
    ];
    await h.load([...look, ...look]);
    await h.away();
    const [{ run_id: first } = {}] = await fire(h, id, 1);
    const [passages, notes] = home.results(first!);
    expect(passages).toMatchObject({ tool: 'knowledge_search', status: 'done' });
    expect(passages!.text).toContain('The north gate opens at seven.');
    expect(passages!.text).not.toContain('south');
    expect(notes!.text).toContain('The gate is red.');
    const [request] = await h.calls();
    expect(JSON.stringify(request)).toContain('The north gate opens at seven.');
    expect(home.onHost('select state from session_taint')).toEqual([{ state: 'exposed' }]);

    const sent = () => home.onHost('select template_sha256 from link_installs');
    const before = sent();
    await memory.delete({ ids: [note.id] });
    await knowledge.setHostCopy({ id: gates, enabled: false });
    await h.back();
    await h.until(sent).not.toEqual(before);
    await h.until(() => installRow(h, id)).toMatchObject({ state: 'installed', last_error: null });
    await h.away();
    const runs = await fire(h, id, 2);
    const second = runs.map(({ run_id: at }) => at).find((at) => at !== first);
    const texts = home.results(second!).map(({ text }) => text);
    expect(texts).toHaveLength(2);
    expect(texts.join()).not.toMatch(/seven|red/);
  });
});
