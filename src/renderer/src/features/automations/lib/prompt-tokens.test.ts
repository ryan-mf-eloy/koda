import { describe, expect, it } from 'vitest';
import {
  completeMention,
  filterCandidates,
  findMentionTrigger,
  insertAt,
  promptReferences,
  tokenizePrompt,
  type PromptRefs,
} from './prompt-tokens';

const refs: PromptRefs = {
  agents: [
    { id: 'nova', name: 'Nova' },
    { id: 'rune', name: 'Rune' },
  ],
  skills: [
    { id: 'sk-release-notes', name: 'release-notes' },
    { id: 'sk-bug-triage', name: 'bug-triage' },
  ],
};

describe('tokenizePrompt', () => {
  it('splits agents, skills and variables from text', () => {
    expect(
      tokenizePrompt('Ask @Nova to use @skill:release-notes since {{last_run}}.', refs),
    ).toEqual([
      { kind: 'text', text: 'Ask ' },
      { kind: 'agent', text: '@Nova', id: 'nova' },
      { kind: 'text', text: ' to use ' },
      { kind: 'skill', text: '@skill:release-notes', id: 'sk-release-notes' },
      { kind: 'text', text: ' since ' },
      { kind: 'variable', text: '{{last_run}}', name: 'last_run' },
      { kind: 'text', text: '.' },
    ]);
  });

  it('matches agent names case-insensitively and whole names only', () => {
    expect(tokenizePrompt('@nova', refs)).toEqual([{ kind: 'agent', text: '@nova', id: 'nova' }]);
    expect(tokenizePrompt('@Novak', refs)).toEqual([{ kind: 'text', text: '@Novak' }]);
  });

  it('leaves emails and unknown skills as text', () => {
    expect(tokenizePrompt('mail me@nova.dev', refs)).toEqual([
      { kind: 'text', text: 'mail me@nova.dev' },
    ]);
    expect(tokenizePrompt('@skill:unknown', refs)).toEqual([
      { kind: 'text', text: '@skill:unknown' },
    ]);
  });

  it('keeps the text intact when joined back', () => {
    const text = '@Rune, run @skill:bug-triage on {{event.url}} (cc @Nova)';
    expect(
      tokenizePrompt(text, refs)
        .map((segment) => segment.text)
        .join(''),
    ).toBe(text);
  });

  it('returns nothing for empty text', () => {
    expect(tokenizePrompt('', refs)).toEqual([]);
  });
});

describe('promptReferences', () => {
  it('lists each mentioned agent and skill once', () => {
    expect(promptReferences('@Nova @skill:bug-triage @nova @Rune', refs)).toEqual({
      agentIds: ['nova', 'rune'],
      skillIds: ['sk-bug-triage'],
    });
  });
});

describe('findMentionTrigger', () => {
  it('finds an @ before the caret', () => {
    expect(findMentionTrigger('Ask @No', 7)).toEqual({ start: 4, query: 'No', scope: 'all' });
    expect(findMentionTrigger('@', 1)).toEqual({ start: 0, query: '', scope: 'all' });
  });

  it('narrows to skills after @skill:', () => {
    expect(findMentionTrigger('use @skill:rel', 14)).toEqual({
      start: 4,
      query: 'rel',
      scope: 'skill',
    });
  });

  it('ignores emails, finished mentions and other prefixes', () => {
    expect(findMentionTrigger('me@nova', 7)).toBeNull();
    expect(findMentionTrigger('@Nova ', 6)).toBeNull();
    expect(findMentionTrigger('@foo:bar', 8)).toBeNull();
  });
});

describe('filterCandidates', () => {
  const items = [
    { name: 'Rune', keywords: 'Builder' },
    { name: 'Nova', keywords: 'Team lead' },
    { name: 'Juno', keywords: 'Reviewer' },
  ];
  it('ranks prefix, then contains, then keywords', () => {
    expect(filterCandidates(items, 'un').map((item) => item.name)).toEqual(['Rune', 'Juno']);
    expect(filterCandidates(items, 'n').map((item) => item.name)).toEqual(['Nova', 'Rune', 'Juno']);
    expect(filterCandidates(items, 'lead').map((item) => item.name)).toEqual(['Nova']);
    expect(filterCandidates(items, '')).toBe(items);
  });
});

describe('editing', () => {
  it('completes a mention and adds one space', () => {
    expect(completeMention('Ask @No please', 4, 7, '@Nova')).toEqual({
      text: 'Ask @Nova please',
      caret: 10,
    });
  });

  it('inserts at the selection, padding mentions that would glue to a word', () => {
    expect(insertAt('Hello', 5, 5, '@')).toEqual({ text: 'Hello @', caret: 7 });
    expect(insertAt('Hello ', 6, 6, '@skill:')).toEqual({ text: 'Hello @skill:', caret: 13 });
    expect(insertAt('a b', 1, 2, '{{date}}')).toEqual({ text: 'a{{date}}b', caret: 9 });
  });
});
