import { describe, expect, it } from 'vitest';
import { pcm } from '../../../../test/fixtures/pcm';
import { desktopFixture, POLL, upload, type Desktop } from './m4-fixture';
import { addScan, awaitStatus, chunks, ocrLedger } from './m4-knowledge-fixture';
import { startVisionProvider } from '../../../../test/fixtures/knowledge-provider';

const transcriptionSlug = 'gpt-5.4-mini';

async function addRecording(t: Desktop, agentId: string) {
  const { providers, knowledge } = t.client;
  const cloud = (await providers.list({})).find((row) => row.brand === 'openai')!;
  // Use a known catalogue key so the public override can expose the specialist route.
  await providers.setModelOverride({
    catalogueKey: 'openai/' + transcriptionSlug,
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
  const modelId = cloud.id + ':' + transcriptionSlug;
  await providers.setModelEnabled({ modelId, enabled: true });
  const file = await upload(t.client, 'lecture.wav', pcm(1));
  const added = await knowledge.addFiles({ agentId, uploads: [file], transcribeMedia: true });
  expect(added.value.skipped).toEqual([]);
  return added.value.items[0]!.id;
}

describe('L13 §6: paid media recovery', { timeout: 60_000 }, () => {
  it('a crash during paid OCR requires fresh consent for exactly the interrupted page', async () => {
    let calls = 0,
      interrupt = 2;
    const t = await desktopFixture(() =>
      startVisionProvider((req) => {
        if (req.path.endsWith('/chat/completions') && ++calls === interrupt) return { hang: true };
        return undefined;
      }),
    )();
    const { agent } = await t.chat();
    const { id } = await addScan(t, agent.id, 2);
    const first = [{ agent_id: agent.id, status: 'ok' }];
    const resume = (idempotencyKey?: string) =>
      t.client.knowledge.resume({ id, confirmEstimate: true, idempotencyKey });
    const oldDecision = '01JM0CK00000000000000000C2';
    for (const expected of [2, 3]) {
      await expect
        .poll(() => {
          t.clock.advance(0);
          return calls;
        }, POLL)
        .toBe(expected);
      expect(ocrLedger(t)).toEqual(first);
      await t.restart(true);
      await expect
        .poll(async () => {
          t.clock.advance(0);
          const item = await t.client.knowledge.get({ id });
          return item.paused || item.status !== 'indexing' ? item.status : null;
        }, POLL)
        .not.toBeNull();
      const item = await t.client.knowledge.get({ id });
      expect(calls).toBe(expected);
      expect(item).toMatchObject({
        status: 'indexing',
        paused: { reason: 'confirm', tokens: 0, costMicro: null },
        warnings: [{ key: 'agents.indexing.mediaInterrupted' }],
      });
      expect(ocrLedger(t)).toEqual(first);
      expect(chunks(t, id)).toEqual([]);
      if (expected === 2) {
        interrupt = 3;
        await resume(oldDecision);
      } else {
        await resume(oldDecision);
        await awaitStatus(t, id, 'confirm');
        expect(calls).toBe(expected);
        await resume();
      }
      await expect(resume()).rejects.toMatchObject({ code: 'knowledge.not_paused' });
    }
    await awaitStatus(t, id, 'indexed');
    expect(calls).toBe(4);
    expect(ocrLedger(t)).toEqual([...first, ...first]);
    expect(chunks(t, id).length).toBeGreaterThan(0);
  });

  it('an explicit rate limit is retried with backoff and no interrupted-charge warning', async () => {
    let calls = 0;
    const t = await desktopFixture(() =>
      startVisionProvider((req) => {
        if (req.path.endsWith('/chat/completions') && ++calls === 1)
          return { status: 429, json: { error: { message: 'try later' } } };
        return undefined;
      }),
    )();
    const { agent } = await t.chat();
    const { id } = await addScan(t, agent.id, 1);
    await expect
      .poll(() => {
        t.clock.advance(0);
        return t.db
          .prepare("SELECT attempts FROM jobs WHERE dedup_key=? AND status='queued'")
          .pluck()
          .get('knowledge:' + id);
      }, POLL)
      .toBe(1);
    expect(calls).toBe(1);
    expect((await t.client.knowledge.get({ id })).paused).toBeUndefined();
    t.clock.advance(60_000);
    await awaitStatus(t, id, 'indexed');
    expect(calls).toBe(2);
    expect(ocrLedger(t)).toEqual([
      { agent_id: agent.id, status: 'error' },
      { agent_id: agent.id, status: 'ok' },
    ]);
  });

  it('a lost transcription response records unknown cost and waits across reboot', async () => {
    let calls = 0;
    const t = await desktopFixture(() =>
      startVisionProvider((req) => {
        if (req.path === '/v1/models')
          return {
            status: 200,
            json: {
              object: 'list',
              data: [{ id: transcriptionSlug, object: 'model', created: 0, owned_by: 'fake' }],
            },
          };
        if (req.path === '/v1/audio/transcriptions')
          return ++calls === 1
            ? { reset: true }
            : { status: 200, json: { text: 'Silver cloud', language: 'english', duration: 1 } };
        return undefined;
      }),
    )();
    const { agent } = await t.chat();
    const id = await addRecording(t, agent.id);
    const usage = () =>
      t.db
        .prepare(
          "SELECT status,cost_micro FROM usage_events WHERE purpose='transcription' ORDER BY at",
        )
        .all();
    await expect
      .poll(() => {
        t.clock.advance(0);
        return usage().length;
      }, POLL)
      .toBe(1);
    expect(usage()).toEqual([{ status: 'error', cost_micro: null }]);
    await awaitStatus(t, id, 'confirm');
    await t.restart();
    t.clock.advance(5 * 60_000);
    await awaitStatus(t, id, 'confirm');
    expect(calls).toBe(1);
    await t.client.knowledge.resume({ id, confirmEstimate: true });
    await awaitStatus(t, id, 'indexed');
    expect(calls).toBe(2);
    expect(usage()).toEqual([
      { status: 'error', cost_micro: null },
      { status: 'ok', cost_micro: null },
    ]);
    const [chunk] = chunks(t, id);
    expect((await t.client.knowledge.chunk({ itemId: id, chunk: Number(chunk) })).text).toContain(
      'Silver cloud',
    );
  });
});
