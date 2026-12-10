import { linkMentions, mentionedAgents, mentionId } from './mentions';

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
});
