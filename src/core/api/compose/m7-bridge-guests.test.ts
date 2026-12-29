import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture, turn } from './m4-fixture';
import { call, done, subject } from './m4-proposal-fixture';
import { device } from './m5-grants-fixture';
import { chatDesk, pair } from './m7-bridge-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]), device, [
  'read',
  'manage',
  'chat',
]);
const TEAM = 'The workspace ferry boards at pier eight.';

/** An agent that everybody may write to, with an owner and a guest in its chat. */
async function guests() {
  const d = await chatDesk('telegram', desktop);
  const { agent } = await d.t.chat('Rune', 'auto-edit');
  await d.change(agent.id, { permissions: { audience: 'anyone' } });
  await d.bind(agent.id);
  await pair(d, '7');
  await pair(d, '8', false);
  const { memory, skills } = d.t.client;
  await memory.create({ ...subject, scope: 'agent', agentId: agent.id, pinned: true });
  await memory.create({
    scope: 'workspace',
    kind: 'fact',
    title: 'Ferry',
    content: TEAM,
    pinned: true,
  });
  await skills.create({
    form: {
      name: 'private-global',
      title: 'Owner routine',
      description: 'Confidential cadence',
      scope: 'global',
      instructions: 'Only for owners.',
      tools: [],
      files: [],
    },
  });
  let count = 0;
  /** The answer of each person that the run has to ask for, and every request to the model. */
  async function say(from: string, text: string, ...turns: object[]) {
    await d.t.load([...turns, done]);
    await d.write(from, text);
    count += 1;
    const asked: { reason_codes: string; details: string; always_offered: number }[] = [];
    const ended = () => d.runs().filter(({ status }) => status === 'completed').length === count;
    while (!ended()) {
      await d.settle();
      for (const row of d.rows<{ id: string } & (typeof asked)[number]>(
        "select * from approvals where state = 'pending'",
      )) {
        asked.push(row);
        await d.t.client.approvals.answer({ approvalId: row.id, answer: 'deny' });
      }
    }
    await d.answered(count);
    const calls = await d.t.calls();
    return {
      asked,
      tools: JSON.stringify(calls[0]?.['tools']),
      prompt: JSON.stringify(calls[0]?.['prompt']),
      last: JSON.stringify(calls.at(-1)?.['prompt']),
    };
  }
  return { d, agentId: agent.id, say };
}

it('L09 AC 25, L09 AC 56, L09 AC 61: a guest in a chat sees no memory, knowledge or words of the owner', async () => {
  const { d, agentId, say } = await guests();
  const owner = await say('7', 'My own itinerary');
  expect(owner.prompt).toContain(TEAM);
  expect(owner.prompt).toContain(subject.content);
  expect(owner.tools).toContain('memory_search');

  const guest = await say('8', '@Vesna, where do we go?');
  for (const hidden of [TEAM, subject.content, 'My own itinerary', 'private-global'])
    expect(guest.prompt).not.toContain(hidden);
  for (const tool of ['memory_search', 'knowledge_search']) expect(guest.tools).not.toContain(tool);
  const conversation = d.runs().at(-1)?.conversation_id ?? '';
  expect(guest.prompt).toContain(`/external/${conversation}`);

  // Only the desktop opens the agent's own memory to guests, never that of the workspace.
  const { rev } = await d.t.client.agents.get({ id: agentId });
  const permissions = { externalMemory: 'pinned-and-recall', externalKnowledge: true } as const;
  await expect(
    d.t.device(device).agents.update({ id: agentId, rev, patch: { permissions } }),
  ).rejects.toMatchObject({ code: 'rpc.forbidden' });
  await d.change(agentId, { permissions });
  const open = await say('8', 'And now?');
  expect(open.tools).toContain('memory_search');
  expect(open.tools).toContain('knowledge_search');
  expect(open.prompt).toContain(subject.content);
  expect(open.prompt).not.toContain(TEAM);
});

it('L09 AC 57, L09 AC 77: what a guest asks to keep needs the owner, and global skills stay closed', async () => {
  const { say } = await guests();
  const kept = await say(
    '8',
    'Remember the pier',
    turn([
      call('remember', { kind: 'fact', title: 'Pier', content: 'Pier nine.', scope: 'agent' }),
    ]),
  );
  expect(kept.asked).toHaveLength(1);
  expect(kept.asked[0]).toMatchObject({ always_offered: 0 });
  expect(kept.asked[0]?.reason_codes).toContain('protected_record');
  expect(kept.asked[0]?.details).toContain('external');

  const skill = await say(
    '8',
    'Use the routine',
    turn([call('load_skill', { name: 'private-global' })]),
  );
  expect(skill.last).toContain('skill.not_available');
  expect(skill.last).not.toContain('Only for owners.');
});
