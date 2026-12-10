import {
  canonicalMentions,
  deleteMention,
  linkMentions,
  mentionedAgents,
  mentionId,
  mentionRanges,
  splitMentions,
} from './mentions';

const agents = [
  { id: 'nova', name: 'Nova' },
  { id: 'rune', name: 'Rune' },
  { id: 'novak', name: 'Novak' },
];

describe('mentions', () => {
  it('finds mentioned agents once, in order, ignoring case', () => {
    const found = mentionedAgents('@rune can you ask @NOVA? cc @rune', agents);
    expect(found.map((a) => a.id)).toEqual(['rune', 'nova']);
  });

  it('needs a boundary on both sides', () => {
    expect(mentionedAgents('mail me@nova.dev', agents)).toEqual([]);
    expect(mentionedAgents('@novakid', agents)).toEqual([]);
    expect(mentionedAgents('@novak', agents).map((a) => a.id)).toEqual(['novak']);
    expect(mentionedAgents('(@nova)', agents).map((a) => a.id)).toEqual(['nova']);
  });

  it('links mentions with the agent name, leaving code alone', () => {
    const out = linkMentions('Ask @nova, not `@rune`:\n```\n@rune\n```\nthen @Rune.', agents);
    expect(out).toBe(
      'Ask [@Nova](#mention:nova), not `@rune`:\n```\n@rune\n```\nthen [@Rune](#mention:rune).',
    );
  });

  it('reads the agent id back from a link', () => {
    expect(mentionId('#mention:nova')).toBe('nova');
    expect(mentionId('https://example.com')).toBeUndefined();
    expect(mentionId(undefined)).toBeUndefined();
  });

  it('finds mention ranges and splits text around them', () => {
    expect(
      mentionRanges('hi @nova and @Rune.', agents).map((r) => [r.start, r.end, r.target.id]),
    ).toEqual([
      [3, 8, 'nova'],
      [13, 18, 'rune'],
    ]);
    expect(splitMentions('hi @nova!', agents)).toEqual([
      { kind: 'text', text: 'hi ' },
      { kind: 'mention', text: '@nova', target: agents[0] },
      { kind: 'text', text: '!' },
    ]);
    expect(splitMentions('no mentions', agents)).toEqual([{ kind: 'text', text: 'no mentions' }]);
  });

  it('deletes a whole mention with backspace after it or delete before it', () => {
    expect(deleteMention('hi @nova ok', 8, 'Backspace', agents)).toEqual({
      text: 'hi  ok',
      caret: 3,
    });
    expect(deleteMention('hi @nova ok', 3, 'Delete', agents)).toEqual({ text: 'hi  ok', caret: 3 });
    expect(deleteMention('hi @nova ok', 7, 'Backspace', agents)).toBeNull();
    expect(deleteMention('hi @novx', 8, 'Backspace', agents)).toBeNull();
  });

  it('gives mentions the agent casing', () => {
    expect(canonicalMentions('hey @nova and @RUNE, me@nova.dev', agents)).toBe(
      'hey @Nova and @Rune, me@nova.dev',
    );
  });
});
