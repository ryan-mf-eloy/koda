import { it, expect } from 'vitest';
import type { HistoryEntry } from '../ports';
import { prunable, replacePruned, splitTail, fit, turns } from './layout';
function history() {
  const entries: HistoryEntry[] = [];
  const big = ' x'.repeat(1001);
  for (let n = 0; n < 6; n++) {
    const runId = 'run_' + n;
    entries.push({
      kind: 'user',
      messageId: 'u' + n,
      triggeredRunId: runId,
      text: 'review',
      authorLabel: null,
      deliveredBy: null,
      branch: 'current',
      status: 'complete',
      attachments: [{ name: 'plan.pdf', tokens: 1500, part: { type: 'text', text: big } }],
    });
    entries.push({
      kind: 'assistant',
      runId,
      messageId: 'a' + n,
      text: 'answer',
      branch: 'current',
      status: 'complete',
      reasoning: { text: 'old', providerBrand: 'test' },
      toolCalls: [
        {
          providerCallId: null,
          stepId: 's' + n,
          toolName: 'read_file',
          modelResult: n === 1 ? ' a'.repeat(1000) : big,
          status: 'done',
          resolution: null,
          args: { path: 'a.txt' },
        },
      ],
    });
  }
  return entries;
}
it('L07 AC 10, L07 AC 14, L07 AC 40: exact 1000-token and three-run cutoffs preserve immutable transcripts and readable refs', () => {
  const all = history(),
    before = JSON.stringify(all);
  const prunes = prunable(all);
  expect(prunes.filter((p) => p.kind === 'tool_result').map((p) => p.ref)).toEqual(['s0', 's2']);
  expect(prunes.filter((p) => p.kind === 'reasoning')).toHaveLength(5);
  expect(prunes.filter((p) => p.kind === 'attachment')).toHaveLength(3);
  const after = replacePruned(all, prunes);
  expect(JSON.stringify(after[1])).toContain('read_tool_output ref=s0');
  expect(JSON.stringify(after[0])).toContain(
    'plan.pdf, 1500 tokens — read it again with the file tools',
  );
  expect(JSON.stringify(all)).toBe(before);
});
it('L07 AC 13, L07 AC 39: shortens whole turns after dropping lower priorities and refuses to cut the last turn', () => {
  const list = turns(history());
  const { tail, range } = splitTail(list, 20000);
  expect(tail.length).toBe(1);
  expect(range.length).toBe(5);
  const layout = fit({
    prefix: 19000,
    limit: 32000,
    threshold: 24000,
    summary: 1000,
    tail: list,
    items: [
      { kind: 'plan', text: 'a' },
      { kind: 'paths', text: 'b' },
    ],
  });
  expect(layout.items).toEqual([]);
  expect(layout.tail).toHaveLength(1);
  expect(layout.tail[0]?.entries).toHaveLength(2);
  expect(() =>
    fit({ prefix: 31000, limit: 32000, threshold: 32000, summary: 1000, tail: list, items: [] }),
  ).toThrow('context.window_exceeded');
  expect(splitTail(tail, 24000).range).toHaveLength(0);
});
