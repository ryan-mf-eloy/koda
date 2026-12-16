import { act, renderHook, waitFor } from '@testing-library/react';
import { it, expect, afterEach } from 'vitest';
import { createHarness } from '@/services/data/test-harness';
import { setDataLayerForTests } from '@/services/data/runtime';
import { runCommand, loadAgentView, readQuery } from '@/services';
import { useSkillLibrary } from './use-skill-library';
import { saveSkill } from './skill-commands';
afterEach(() => setDataLayerForTests(undefined));
it('L12 refreshes enabled skills and the library after a disconnected edit', async () => {
  const h = createHarness({ target: 'web' });
  setDataLayerForTests(h.layer);
  const agent = await loadAgentView('nova');
  if (!agent) throw new Error('Missing fixture');
  const agentId = agent.coreId;
  const form = {
    scope: 'global' as const,
    title: 'New work',
    description: 'Use to check work.',
    instructions: 'Check it.',
    name: 'work-check',
    tools: [],
    files: [],
  };
  const { id, version } = await saveSkill(form);
  await runCommand('skills.setEnabled', { agentId, skillId: id, enabled: false });
  expect((await readQuery('skills.effective', { agentId })).some((r) => r.skill.id === id)).toBe(
    false,
  );
  const hook = renderHook(() => useSkillLibrary());
  const title = () => hook.result.current.skills.find((row) => row.id === id)?.title;
  await waitFor(() => expect(title()).toBe(form.title));
  act(() => h.transport.close());
  await h.core.client.skills.update({
    id,
    form: { ...form, title: 'Remote title' },
    baseVersion: version,
  });
  act(() => h.transport.open(h.client, 2));
  await waitFor(() => expect(title()).toBe('Remote title'));
});
