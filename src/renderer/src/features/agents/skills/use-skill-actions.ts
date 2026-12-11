import { useTranslation } from 'react-i18next';
import type { Skill } from '@/domain';
import type { AgentView } from '@/services';
import { toast } from '@/design-system/primitives';
import { copySkill, moveSkill, toggleSkill, type SkillPlacement } from '../lib/skills';
import { applyAgentEdit } from '../store/agent-writes';
import { newSkillId, useSkillsStore } from '../store/skills-store';

/** Switches a library skill off for one agent (its own copy replaces it). */
export type DisableForAgent = (agentId: string, skillId: string) => void;

/**
 * Library actions with their toasts: duplicate, copy to an agent, move between the library and
 * agents, delete with undo. `disableFor` defaults to saving the agent (`agents.update`); the
 * agent editor passes its own so the open draft stays in step.
 */
export function useSkillActions(agents: AgentView[], disableFor?: DisableForAgent) {
  const { t } = useTranslation('agents');
  const save = useSkillsStore((state) => state.save);
  const remove = useSkillsStore((state) => state.remove);
  const openSkill = useSkillsStore((state) => state.openSkill);
  const all = () => useSkillsStore.getState().skills;
  const now = () => new Date().toISOString();
  const nameOf = (agentId: string | undefined) =>
    agents.find((agent) => agent.id === agentId)?.name ?? agentId ?? '';

  const disable: DisableForAgent =
    disableFor ??
    ((agentId, skillId) => {
      const agent = agents.find((item) => item.id === agentId);
      if (agent) {
        void applyAgentEdit(agent, {
          ...agent,
          disabledSkills: toggleSkill(agent.disabledSkills, skillId, false),
        }).catch(() => undefined);
      }
    });

  /** A custom copy next to the original (or in the library, for a built-in skill). */
  const duplicate = (skill: Skill) => {
    const builtIn = skill.source === 'built-in';
    const placement: SkillPlacement = { scope: skill.scope, agentId: skill.agentId };
    const copy = copySkill(skill, placement, all(), {
      id: newSkillId(),
      now: now(),
      title: t(builtIn ? 'skills.customTitle' : 'skills.copyTitle', { title: skill.title }),
      suffix: builtIn ? 'custom' : 'copy',
    });
    save(copy);
    openSkill(copy.id);
    toast({ tone: 'success', title: t('skills.toast.duplicated', { title: copy.title }) });
  };

  /** A copy that belongs to one agent; the agent stops using the library version. */
  const copyToAgent = (skill: Skill, agentId: string) => {
    const agent = agents.find((item) => item.id === agentId);
    const copy = copySkill(skill, { scope: 'agent', agentId }, all(), {
      id: newSkillId(),
      now: now(),
      title: skill.title,
      suffix: agent?.id ?? 'agent',
    });
    save(copy);
    if (skill.scope === 'global') disable(agentId, skill.id);
    openSkill(copy.id);
    toast({
      tone: 'success',
      title: t('skills.toast.copied', { name: nameOf(agentId) }),
      description: t('skills.toast.copiedHint', { name: nameOf(agentId), title: skill.title }),
    });
  };

  /** Moves a custom skill; returns false (with a toast) when the name is taken there. */
  const move = (skill: Skill, placement: SkillPlacement): boolean => {
    const result = moveSkill(skill, placement, all(), now());
    if (!result.ok) {
      toast({
        tone: 'danger',
        title: t('skills.toast.moveTaken', { name: skill.name }),
        description: t('skills.toast.moveTakenHint'),
      });
      return false;
    }
    save(result.skill);
    toast({
      title:
        placement.scope === 'global'
          ? t('skills.toast.movedGlobal', { title: skill.title })
          : t('skills.toast.movedAgent', { title: skill.title, name: nameOf(placement.agentId) }),
      action: { label: t('common:actions.undo'), onClick: () => save(skill) },
    });
    return true;
  };

  const destroy = (skill: Skill) => {
    remove(skill.id);
    toast({
      title: t('skills.toast.deleted', { title: skill.title }),
      action: { label: t('common:actions.undo'), onClick: () => save(skill) },
    });
  };

  return { duplicate, copyToAgent, move, destroy };
}
