import { expect, it } from 'vitest';
import { cardOf } from './call-card';

/** What the person reads before they say yes (L09 §5.8). A stranger chose each word of the input. */

const deps = {
  redact: (text: string) => text.replaceAll('sk-canary', '[secret]'),
  nameOf: (id: string) => (id === 'agt_1' ? 'Rune' : undefined),
};
const card = (input: unknown, { path = 'agents.delete', sensitive = false } = {}) =>
  cardOf({ path, input, sensitive, device: 'Phone' }, deps).map(
    ({ labelKey, value }) => `${labelKey.replace('approval.remote.', '')} ${value}`,
  );

it('names the device, the action and what it acts on', () => {
  expect(card({ id: 'agt_1', cancelRuns: true, idempotencyKey: 'k', gone: undefined })).toEqual([
    'device Phone',
    'action agents.delete',
    'input id: Rune (agt_1)',
    'input cancelRuns: true',
  ]);
  expect(card(undefined)).toEqual(['device Phone', 'action agents.delete']);
});

it('shows no secret of an input, also deep in it and in an address', () => {
  const text = card({
    note: 'my sk-canary',
    url: 'https://ada:word@example.com/a?token=t1#t2',
    list: [{ url: 'https://ada:word@example.com/b?token=t1' }],
  }).join('\n');
  expect(text).toContain('note: my [secret]');
  expect(text).toContain('url: https://example.com/a');
  for (const secret of ['canary', 'ada', 'word', 't1', 't2']) expect(text).not.toContain(secret);
});

it('says what it leaves out: a sensitive field, too many of them, a long text', () => {
  const path = 'code.writeTerminal';
  expect(card({ id: 'trm_1', data: 'rm -rf /' }, { path, sensitive: true })).toEqual([
    'device Phone',
    `action ${path}`,
    'input id: trm_1',
    'hidden data',
  ]);
  // A sensitive procedure that nobody listed shows no value at all.
  expect(card({ key: 'v' }, { path: 'x.new', sensitive: true }).slice(2)).toEqual(['hidden key']);
  const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${i.toString()}`, i]));
  expect(card(many).at(-1)).toBe('hidden f14, f15, f16, f17, f18, f19');
  const long = card({ text: 'a'.repeat(5_000) });
  expect(long.at(-1)).toBe('truncated true');
  expect(long[2]?.length).toBeLessThan(620);
});
