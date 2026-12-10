import { beforeEach, describe, expect, it } from 'vitest';
import type { Skill } from '@/domain';
import { useSkillsStore } from './skills-store';

const skill = (id: string, extra: Partial<Skill> = {}): Skill => ({
  id,
  name: id,
  title: id,
  description: 'Use when testing the store.',
  instructions: '',
  files: [],
  tools: [],
  scope: 'global',
  source: 'custom',
  updatedAt: '2026-12-10T00:00:00Z',
  ...extra,
});

describe('skills store', () => {
  beforeEach(() => {
    useSkillsStore.setState({ status: 'idle', skills: [], editor: null, editorKey: 0 });
  });

  it('loads the served library once and keeps skills added before it arrived', async () => {
    useSkillsStore.getState().add([skill('early', { scope: 'agent', agentId: 'iris' })]);
    await useSkillsStore.getState().load();
    const { skills, status } = useSkillsStore.getState();
    expect(status).toBe('ready');
    expect(skills.some((item) => item.id === 'sk-release-notes')).toBe(true);
    expect(skills.at(-1)?.id).toBe('early');
    const count = skills.length;
    await useSkillsStore.getState().load();
    expect(useSkillsStore.getState().skills).toHaveLength(count);
  });

  it('upserts and removes by id', () => {
    const { save, remove } = useSkillsStore.getState();
    save(skill('a'));
    save({ ...skill('a'), title: 'Renamed' });
    save(skill('b'));
    expect(useSkillsStore.getState().skills.map((item) => item.title)).toEqual(['Renamed', 'b']);
    remove('a');
    expect(useSkillsStore.getState().skills.map((item) => item.id)).toEqual(['b']);
  });

  it('opens the editor with a fresh key every time', () => {
    const { openNew, openSkill, closeEditor } = useSkillsStore.getState();
    openNew({ scope: 'agent', agentId: 'rune' });
    expect(useSkillsStore.getState().editor).toEqual({
      kind: 'new',
      placement: { scope: 'agent', agentId: 'rune' },
    });
    const first = useSkillsStore.getState().editorKey;
    openSkill('b');
    expect(useSkillsStore.getState().editorKey).toBe(first + 1);
    closeEditor();
    expect(useSkillsStore.getState().editor).toBeNull();
  });
});
