import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Agent } from '@/domain';
import { toast } from '@/design-system/primitives';
import { useTranslation } from 'react-i18next';
import { formToAgent, formToTemplate, type CreationForm } from '../lib/creation';
import { agentIdFor, useAgentsStore } from '../store/agents-store';
import { useSkillsStore } from '../store/skills-store';
import { useTemplatesStore } from '../store/templates-store';

/** The success moment stays short: the editor opens right after. */
const CELEBRATE_MS = 1200;

/**
 * Creates the agent locally (and, when asked, saves the form as a template), plays the success
 * moment, then opens its editor.
 */
export function useCreateAgent() {
  const { t } = useTranslation('agents');
  const navigate = useNavigate();
  const add = useAgentsStore((state) => state.create);
  const addSkills = useSkillsStore((state) => state.add);
  const [created, setCreated] = useState<Agent | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const create = (
    form: CreationForm,
    takenIds: string[],
    { saveAsTemplate = false }: { saveAsTemplate?: boolean } = {},
  ) => {
    const id = agentIdFor(form.name, takenIds);
    const now = new Date().toISOString();
    const agent = formToAgent(form, id, now);
    add(agent);
    addSkills(agent.skills);
    if (saveAsTemplate) useTemplatesStore.getState().save(formToTemplate(form, now));
    setCreated(agent);
    toast({
      tone: 'success',
      title: t('create.toastTitle', { name: agent.name }),
      description: t('create.toastBody'),
    });
    timer.current = window.setTimeout(
      () => navigate(`/agents/${id}?section=overview`),
      CELEBRATE_MS,
    );
  };

  return { create, created };
}
