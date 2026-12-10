import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentTemplate } from '@/domain';
import type { TemplateInput } from '../lib/creation';
import { uniqueTemplateName, useTemplatesStore } from './templates-store';

const input = (name: string, savedAt = '2026-12-10T12:00:00.000Z'): TemplateInput => ({
  name,
  role: 'Reviewer',
  description: 'Reviews pull requests.',
  mascot: { seed: 'm', shape: 'cloud', hue: 'iris', accessory: 'none' },
  skills: ['code-review-checklist'],
  savedAt,
});

const named = (id: string, name: string, savedAt: string): AgentTemplate => ({
  ...input(name, savedAt),
  id,
});

describe('templates store', () => {
  beforeEach(() => {
    useTemplatesStore.setState({ status: 'idle', templates: [] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads the saved templates once, newest first, keeping saves made while loading', async () => {
    const early = useTemplatesStore.getState().save(input('Early', '2099-01-01T00:00:00.000Z'));
    await useTemplatesStore.getState().load();
    const { templates, status } = useTemplatesStore.getState();
    expect(status).toBe('ready');
    expect(templates[0]?.id).toBe(early.id);
    expect(templates.length).toBeGreaterThan(1);
    const dates = templates.map((item) => item.savedAt);
    expect(dates).toEqual([...dates].sort().reverse());
    await useTemplatesStore.getState().load();
    expect(useTemplatesStore.getState().templates).toHaveLength(templates.length);
  });

  it('saves with a fresh id, newest first, and numbers taken names', () => {
    const { save } = useTemplatesStore.getState();
    const first = save(input('Reviewer', '2026-12-01T00:00:00.000Z'));
    const second = save(input(' reviewer ', '2026-12-09T00:00:00.000Z'));
    expect(second.id).not.toBe(first.id);
    expect(second.name).toBe('reviewer 2');
    expect(useTemplatesStore.getState().templates.map((item) => item.id)).toEqual([
      second.id,
      first.id,
    ]);
  });

  it('falls back to the role when the name is blank', () => {
    expect(useTemplatesStore.getState().save(input('  ')).name).toBe('Reviewer');
  });

  it('renames, ignoring blanks and numbering clashes', () => {
    useTemplatesStore.setState({
      status: 'ready',
      templates: [
        named('a', 'Alpha', '2026-12-02T00:00:00.000Z'),
        named('b', 'Beta', '2026-12-01T00:00:00.000Z'),
      ],
    });
    const { rename } = useTemplatesStore.getState();
    rename('a', '   ');
    rename('b', 'alpha');
    rename('a', 'Alpha');
    expect(useTemplatesStore.getState().templates.map((item) => item.name)).toEqual([
      'Alpha',
      'alpha 2',
    ]);
  });

  it('removes and restores in place', () => {
    const a = named('a', 'Alpha', '2026-12-03T00:00:00.000Z');
    const b = named('b', 'Beta', '2026-12-02T00:00:00.000Z');
    const c = named('c', 'Gamma', '2026-12-01T00:00:00.000Z');
    useTemplatesStore.setState({ status: 'ready', templates: [a, b, c] });
    const { remove, restore } = useTemplatesStore.getState();
    remove('b');
    expect(useTemplatesStore.getState().templates.map((item) => item.id)).toEqual(['a', 'c']);
    restore(b);
    restore(b);
    expect(useTemplatesStore.getState().templates.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('uniqueTemplateName', () => {
  it('trims, caps the length and skips the template being renamed', () => {
    const list = [named('a', 'Docs', '2026-12-01T00:00:00.000Z')];
    expect(uniqueTemplateName('  Docs ', list)).toBe('Docs 2');
    expect(uniqueTemplateName('Docs', list, 'a')).toBe('Docs');
    expect(uniqueTemplateName('x'.repeat(80), [])).toHaveLength(48);
  });
});
