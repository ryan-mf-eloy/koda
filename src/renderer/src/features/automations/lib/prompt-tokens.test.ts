import { describe, expect, it } from 'vitest';
import {
  completeMention,
  deleteToken,
  filterCandidates,
  findMentionTrigger,
  insertAt,
  normalizeSelection,
  promptReferences,
  stepPosition,
  tokenizePrompt,
  tokenRanges,
  typeBesideToken,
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

describe('atomic tokens', () => {
  // "Ask @Nova to {{date}} x" → @Nova is 4–9, {{date}} is 13–21.
  const text = 'Ask @Nova to {{date}} x';
  const ranges = tokenRanges(tokenizePrompt(text, refs));
  const at = (position: number) => ({ start: position, end: position });

  it('finds where each token sits', () => {
    expect(ranges).toEqual([
      { start: 4, end: 9, kind: 'agent' },
      { start: 13, end: 21, kind: 'variable' },
    ]);
  });

  it('snaps a caret inside a token to the nearest edge', () => {
    expect(normalizeSelection(ranges, at(5))).toEqual(at(4));
    expect(normalizeSelection(ranges, at(8))).toEqual(at(9));
    expect(normalizeSelection(ranges, at(9))).toEqual(at(9));
    expect(normalizeSelection(ranges, at(2))).toEqual(at(2));
  });

  it('grows a selection that cuts a token to cover it', () => {
    expect(normalizeSelection(ranges, { start: 1, end: 6 })).toEqual({ start: 1, end: 9 });
    expect(normalizeSelection(ranges, { start: 7, end: 15 })).toEqual({ start: 4, end: 21 });
    expect(normalizeSelection(ranges, { start: 0, end: 3 })).toEqual({ start: 0, end: 3 });
  });

  it('steps over a whole token with the arrows', () => {
    expect(stepPosition(ranges, 4, 'right', text.length)).toBe(9);
    expect(stepPosition(ranges, 9, 'left', text.length)).toBe(4);
    expect(stepPosition(ranges, 3, 'right', text.length)).toBe(4);
    expect(stepPosition(ranges, 0, 'left', text.length)).toBe(0);
    expect(stepPosition(ranges, text.length, 'right', text.length)).toBe(text.length);
  });

  it('removes a whole token with Backspace after it or Delete before it', () => {
    expect(deleteToken(text, ranges, at(9), 'Backspace')).toEqual({
      text: 'Ask  to {{date}} x',
      caret: 4,
    });
    expect(deleteToken(text, ranges, at(13), 'Delete')).toEqual({
      text: 'Ask @Nova to  x',
      caret: 13,
    });
    expect(deleteToken(text, ranges, at(10), 'Backspace')).toBeNull();
    expect(deleteToken(text, ranges, { start: 4, end: 9 }, 'Backspace')).toBeNull();
  });

  it('keeps a typed character from gluing onto a mention', () => {
    expect(typeBesideToken(text, ranges, at(9), 's')).toEqual({
      text: 'Ask @Nova s to {{date}} x',
      caret: 11,
    });
    expect(typeBesideToken(text, ranges, at(4), 'x')).toEqual({
      text: 'Ask x @Nova to {{date}} x',
      caret: 5,
    });
    expect(typeBesideToken(text, ranges, at(9), ',')).toBeNull();
    // Variables do not change meaning when text touches them.
    expect(typeBesideToken(text, ranges, at(21), 'y')).toBeNull();
  });
});
