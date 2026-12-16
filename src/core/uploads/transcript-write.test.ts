import { it, expect, vi } from 'vitest';
import { migratedTestDb, seedSession } from '../db/testing';
import type { WriteTx } from '../db';
import { createUploads } from './create';
import { desktop, testUpload } from './test-upload';
import { accessible, addMessage, fakeVoice } from './test-message';
import { pcm } from './media-fixtures';

it('L14 AC 36 projects a fresh transcript exactly once in the matching derivative transaction', async () => {
  const t = migratedTestDb();
  const u = testUpload(t);
  const f = fakeVoice(u, t.logger);
  const m = seedSession(t.db, t.ids);
  const messageId = addMessage(u, m);
  const committed: unknown[] = [];
  const appendTranscript = vi.fn(
    (tx: WriteTx, id: string, ord: number, source: string, text: string) => {
      const ref = tx.conn
        .prepare("SELECT 1 FROM blob_derivatives WHERE source_blob_id=? AND kind='transcript'")
        .get(source);
      expect(ref).toBeTruthy();
      tx.afterCommit(() => committed.push({ id, ord, source, text }));
    },
  );
  const deps = {
    ...u.deps,
    visibility: accessible,
    provider: f.provider,
    truncate: (text: string) => ({ text, truncated: false }),
    appendAudio() {},
    appendTranscript,
    settings: {
      profile: async () => {
        throw new Error();
      },
      changed() {},
    },
    untrusted: (text: string) => text,
  };
  const core = createUploads(deps);
  try {
    await core.recover();
    const first = await u.put(pcm(), 'first.wav');
    const second = await u.put(pcm(), 'second.wav');
    const runId = t.ids.next('run');
    f.paths.transcription = f.remote;
    t.db.write((tx) =>
      core.attachments.attach(
        tx,
        desktop.principal,
        messageId,
        [first, second],
        new Map([[1, f.remote]]),
        runId,
      ),
    );
    const get = () =>
      core.attachments.parts(messageId, { input: ['text'] }, undefined, {
        modelId: f.local,
        runId,
      });
    await Promise.all([get(), get()]);
    expect(appendTranscript).toHaveBeenCalledTimes(1);
    expect(committed).toEqual([
      { id: messageId, ord: 1, source: second.blobId, text: 'Transcribed words' },
    ]);
    expect(f.calls).toHaveLength(1);
    await core.reconcile();
    await get();
    expect(appendTranscript).toHaveBeenCalledTimes(1);
  } finally {
    await core.close();
    f.close();
    await u.close();
    t.close();
  }
});
