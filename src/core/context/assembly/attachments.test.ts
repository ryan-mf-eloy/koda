import { expect, it } from 'vitest';
import { testProfile, fakeRun } from '../testing';
import { testKernel } from '../../kernel/testing';
import { withFiles, imageTokens } from './attachments';
import type { HistoryEntry } from '../ports';
it('L07 AC 3, L07 AC 40: reserves image slots for newer messages and never adapts covered or pruned files again', async () => {
  const { ids } = testKernel();
  const run = fakeRun(ids, { agentId: 'a', sessionId: 's', conversationId: 'c' });
  const entries: HistoryEntry[] = Array.from({ length: 23 }, (_, n) => ({
    kind: 'user',
    messageId: String(n),
    triggeredRunId: null,
    authorLabel: null,
    deliveredBy: null,
    status: 'complete',
    branch: 'current',
    text: 'photo',
  }));
  const calls: string[] = [];
  const out = await withFiles(
    {
      list: () => [
        { name: 'photo', width: 2048, height: 2048, mime: 'image/jpeg', sizeBytes: 128 },
      ],
      parts: async (id, _model, _signal, opts) => {
        calls.push(id);
        return opts?.imageSlots
          ? [{ type: 'image', image: new Uint8Array([1]), mediaType: 'image/jpeg' }]
          : [{ type: 'text', text: '[old image]' }];
      },
    },
    entries,
    run,
    testProfile(),
    undefined,
    new Set(entries.slice(1).map((e) => e.messageId)),
    new Set(['1:0']),
  );
  expect(calls).toHaveLength(21);
  expect(out[2]).toMatchObject({ attachments: [{ part: { text: '[old image]' } }] });
  expect(out.at(-1)).toMatchObject({
    attachments: [{ tokens: imageTokens('anthropic', 2048, 2048) }],
  });
  expect(imageTokens('openai', 4096, 4096)).toBe(85 + 170 * 16);
  expect(imageTokens('google', 512, 512)).toBe(258);
});
