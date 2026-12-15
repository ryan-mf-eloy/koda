import { mkdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreationForm } from '@koda/contracts/entities/agent';
import type { KodaClient } from '@koda/contracts/rpc';
import type { FakeScriptInput } from '../../../../test/fake-model';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
} from '../../../../test/fake-provider-http';
import { tempDir } from '../../kernel/testing';
import {
  connectFakeOllama,
  createInProcessClient,
  fakeHostBridge,
  fakeOsUser,
  openTestCore,
  testKeyWrapper,
} from '../testing';

/**
 * L07 §5.1 section 12 and §5.9 over a composed Core (adv-m3 renderer #4, #5, #6): a run of three
 * model steps sends one assistant/tool pair per earlier step, in order, byte for byte the same on
 * every later step; results come from `context_sent_results`, and a call with only a preview sends
 * the preview and a marker.
 */

const PASS = 'history steps pass phrase';
const POLL = { timeout: 30_000 };

let server: FakeProviderServer;
let home: ReturnType<typeof tempDir>;
let t: ReturnType<typeof openTestCore>;
let client: KodaClient;
let model: { providerId: string; modelId: string };

beforeAll(async () => {
  server = await startFakeProviderServer([...defaultRoutes]);
  home = tempDir('koda-history-steps-home-');
  t = openTestCore({}, undefined, {
    ports: {
      hostBridge: fakeHostBridge({ 'vault.anchorRead': () => ({ unsupported: true }) }),
      keyWrapper: testKeyWrapper(),
      osUser: fakeOsUser({ homeDir: home.path }),
      network: { testProviderBase: server.url },
    },
  });
  client = createInProcessClient(t.core);
  await client.vault.setup({ method: 'passphrase', passphrase: PASS });
  model = await connectFakeOllama(client, server.url);
});
afterAll(() => {
  t.close();
  home.cleanup();
  server.close();
});

function form(): CreationForm {
  return {
    templateId: null,
    name: 'Scribe',
    role: 'Engineer',
    description: '',
    mascot: { seed: 'scribe', shape: 'circle', hue: 'moss', accessory: 'none' },
    providerId: model.providerId,
    modelId: model.modelId,
    effort: 'medium',
    instructions: 'You follow the script.',
    tools: [],
    skills: [],
    disabledSkills: [],
    knowledge: [],
    permissions: {
      mode: 'full-access',
      canSendMessages: false,
      canSpendMoney: false,
      canDeleteFiles: true,
      canPublish: false,
      audience: 'only-me',
    },
  } as CreationForm;
}

const turn = (stream: FakeScriptInput['turns'][number]['stream']) => ({
  stream,
  usage: { input: 100, output: 10 },
});

interface PromptMessage {
  role: string;
  content: unknown;
}

/** The messages of a recorded call after the system prompt and the user's turn. */
function afterUser(call: Record<string, unknown>, userText: string): PromptMessage[] {
  const prompt = call['prompt'] as PromptMessage[];
  const at = prompt.findIndex(
    (m) => m.role === 'user' && JSON.stringify(m.content).includes(userText),
  );
  return prompt.slice(at + 1);
}

describe('history per model step (L07 §5.1, §5.9)', { timeout: 90_000 }, () => {
  it('a three-step run sends one stable assistant/tool pair per earlier step, results as sent', async () => {
    const agent = (await client.agents.create({ form: form() })).value;
    const dm = (await client.conversations.create({ kind: 'dm', agentIds: [agent.id] })).value;
    const db = t.core.db.conn;
    const outputDir = db
      .prepare('select output_dir from agents where id = ?')
      .pluck()
      .get(agent.id) as string;
    mkdirSync(outputDir, { recursive: true });
    await client.test.fakeModel.load({
      connectionId: model.providerId,
      script: {
        turns: [
          turn([
            { text: 'First I write a.' },
            { toolCall: { name: 'write_file', args: { path: 'a.md', content: 'A' } } },
          ]),
          {
            when: { toolResultFor: 'write_file' },
            ...turn([
              { text: 'Then b.' },
              { toolCall: { name: 'write_file', args: { path: 'b.md', content: 'B' } } },
            ]),
          },
          { when: { toolResultFor: 'write_file' }, ...turn([{ text: 'Done.' }]) },
        ],
      },
    });
    const sent = await client.sessions.send({
      conversationId: dm.id,
      text: 'write two files',
      uploadIds: [],
      delivery: 'queue',
    });
    await expect
      .poll(
        () => db.prepare('select status from runs where id = ?').pluck().get(sent.value.runId),
        POLL,
      )
      .toBe('completed');
    const calls = (await client.test.fakeModel.calls({ connectionId: model.providerId })).calls;
    expect(calls).toHaveLength(3);
    const second = afterUser(calls[1] ?? {}, 'write two files');
    const third = afterUser(calls[2] ?? {}, 'write two files');
    expect(third.map((m) => m.role)).toEqual(['assistant', 'tool', 'assistant', 'tool']);
    const textOf = (m: PromptMessage | undefined) =>
      (m?.content as { type: string; text?: string }[])
        .filter((p) => p.type === 'text')
        .map((p) => p.text)
        .join('');
    // Text written after a tool result comes after that result, never before the call.
    expect(textOf(third[0])).toBe('First I write a.');
    expect(textOf(third[2])).toBe('Then b.');
    // The first step's pair is byte-identical on steps 2 and 3 (its cache breakpoint is read).
    expect(JSON.stringify(third.slice(0, 2))).toBe(JSON.stringify(second.slice(0, 2)));
    // Each result is what the model was sent, kept in `context_sent_results`.
    const stored = db
      .prepare(
        `select r.text from context_sent_results r join steps s on s.id = r.step_id
          where s.run_id = ? order by s.ord`,
      )
      .pluck()
      .all(sent.value.runId) as string[];
    expect(stored).toHaveLength(2);
    const results = [third[1], third[3]].map((m) =>
      JSON.stringify((m?.content as { output: { value: string } }[])[0]?.output.value),
    );
    expect(results).toEqual(stored.map((text) => JSON.stringify(text)));
  });

  it('a call whose sent text was not kept sends its preview and a fixed marker', async () => {
    const db = t.core.db.conn;
    const dm = db
      .prepare(
        "select c.id from conversations c join agents a on a.id = c.lead_agent_id where a.name = 'Scribe'",
      )
      .pluck()
      .get() as string;
    db.prepare('delete from context_sent_results').run();
    await client.test.fakeModel.load({
      connectionId: model.providerId,
      script: { turns: [turn([{ text: 'Seen.' }])] },
    });
    const before = (await client.test.fakeModel.calls({ connectionId: model.providerId })).calls
      .length;
    const sent = await client.sessions.send({
      conversationId: dm,
      text: 'again',
      uploadIds: [],
      delivery: 'queue',
    });
    await expect
      .poll(
        () => db.prepare('select status from runs where id = ?').pluck().get(sent.value.runId),
        POLL,
      )
      .toBe('completed');
    const calls = (await client.test.fakeModel.calls({ connectionId: model.providerId })).calls;
    const prompt = JSON.stringify(calls[before]?.['prompt']);
    expect(prompt).toContain('Only the start of this result was kept');
  });
});
