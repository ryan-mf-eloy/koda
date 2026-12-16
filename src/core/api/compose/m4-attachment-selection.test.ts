import { describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { pcm } from '../../../../test/fixtures/pcm';
import { desktopFixture, POLL, turn, upload, type Desktop } from './m4-fixture';

const device = 'device:dev_01JF0000000000000000000000';
const other = 'device:dev_01JF0000000000000000000001';
const slug = 'gpt-5.4-mini';
const transcript = 'The violet glacier is 82 metres deep.';
const desktop = desktopFixture(
  () =>
    startFakeProviderServer([
      (req) => {
        if (req.path === '/v1/models')
          return {
            status: 200,
            json: {
              object: 'list',
              data: [{ id: slug, object: 'model', created: 0, owned_by: 'fake' }],
            },
          };
        if (req.path === '/v1/audio/transcriptions')
          return { status: 200, json: { text: transcript, language: 'english', duration: 1 } };
      },
      ...defaultRoutes,
    ]),
  device,
);

async function connect(t: Desktop) {
  const { providers } = t.client;
  const cloud = (await providers.list({})).find((row) => row.brand === 'openai')!;
  await providers.setModelOverride({
    catalogueKey: 'openai/' + slug,
    patch: { kind: 'transcription', input: ['audio'] },
  });
  const { value: credential } = await providers.addCredential({
    connectionId: cloud.id,
    kind: 'api-key',
    label: 'Loopback',
    secretFormId: await t.providerForm(),
  });
  expect((await providers.test({ credentialId: credential.id })).value.ok).toBe(true);
  await providers.syncModels({ connectionId: cloud.id });
  const modelId = cloud.id + ':' + slug;
  await providers.setModelEnabled({ modelId, enabled: true });
  return modelId;
}

const done = turn([{ text: 'Noted.' }]);
const calls = (t: Desktop) =>
  t.server.requests.filter((req) => req.path === '/v1/audio/transcriptions').length;
const usage = (t: Desktop) =>
  t.db
    .prepare(
      "SELECT agent_id,conversation_id,model_id,status FROM usage_events WHERE purpose='transcription'",
    )
    .all();
const prompt = async (t: Desktop) => JSON.stringify((await t.calls()).at(-1)?.['prompt']);
async function waitForSteer(t: Desktop, conversationId: string) {
  const form = turn([
    {
      toolCall: {
        name: 'request_secret',
        args: { name: 'Service', host: 'example.test', purpose: 'Connect' },
      },
    },
  ]);
  await t.load([form, done]);
  const {
    value: { runId },
  } = await t.client.sessions.send({
    conversationId,
    text: 'Wait for a form',
    uploadIds: [],
    delivery: 'queue',
  });
  await expect
    .poll(() => {
      t.clock.advance(0);
      return t.db.prepare('SELECT status FROM runs WHERE id=?').pluck().get(runId);
    }, POLL)
    .toBe('waiting_input');
  return runId;
}

describe('L14 §5.4: authenticated attachment adaptation', { timeout: 60_000 }, () => {
  it.each(['queue', 'steer'] as const)(
    'binds a device recording to its sender on %s and reuses only its own transcript',
    async (delivery) => {
      const t = await desktop();
      const { agent, conversationId } = await t.chat();
      const modelId = await connect(t);
      const head = delivery === 'steer' ? await waitForSteer(t, conversationId) : undefined;
      if (!head) await t.load([done]);
      const client = t.device(device);
      const { uploadId } = await upload(client, 'glacier.wav', pcm(1));
      const input = {
        conversationId,
        delivery,
        text: 'Read the recording.',
        uploadIds: [uploadId],
        transcriptions: [{ uploadId, modelId }],
      };
      await expect(t.device(other).sessions.send(input)).rejects.toMatchObject({
        code: 'rpc.forbidden',
      });
      const {
        value: { runId, messageId, disposition },
      } = await client.sessions.send(input);
      if (head) {
        expect(disposition).toBe('steered');
        expect(runId).toBe(head);
      }
      await t.waitForRun(runId);
      expect(
        t.db.prepare('SELECT initiating_principal FROM runs WHERE id=?').pluck().get(runId),
      ).toBe(head ? 'local-desktop' : device);
      expect(
        t.db
          .prepare(
            "SELECT principal FROM session_events WHERE message_id=? AND type='message.created'",
          )
          .pluck()
          .get(messageId),
      ).toBe(device);
      expect(calls(t)).toBe(1);
      const ledger = [
        { agent_id: agent.id, conversation_id: conversationId, model_id: modelId, status: 'ok' },
      ];
      expect(usage(t)).toEqual(ledger);
      expect(await prompt(t)).toContain(transcript);
      expect(await prompt(t)).not.toContain(device);
      expect(t.server.requests.some((req) => req.body.includes(device))).toBe(false);
      const read = async () => {
        const message = (await t.client.messages.list({ conversationId })).items.find(
          (m) => m.id === messageId,
        );
        expect(message?.blocks.filter((b) => b.type === 'audio')).toMatchObject([{ transcript }]);
      };
      await read();
      await t.restart();
      await read();
      await t.load([done]);
      const { value } = await t.client.sessions.send({
        conversationId,
        text: 'Read it again.',
        uploadIds: [],
        delivery: 'queue',
      });
      await t.waitForRun(value.runId);
      expect(await prompt(t)).toContain(transcript);
      expect(calls(t)).toBe(1);
      expect(usage(t)).toEqual(ledger);
    },
  );
});
