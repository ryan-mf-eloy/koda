import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Agent } from '@/domain';
import { toast } from '@/design-system/primitives';
import { useTranslation } from 'react-i18next';
import { formToAgent, type CreationForm } from '../lib/creation';
import { agentIdFor, useAgentsStore } from '../store/agents-store';
import { useSkillsStore } from '../store/skills-store';

const CELEBRATE_MS = 1600;

/** Creates the agent locally, plays the success moment, then opens its editor. */
export function useCreateAgent() {
  const { t } = useTranslation('agents');
  const navigate = useNavigate();
  const add = useAgentsStore((state) => state.create);
  const addSkills = useSkillsStore((state) => state.add);
  const [created, setCreated] = useState<Agent | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const create = (form: CreationForm, _takenNames: string[], takenIds: string[]) => {
    const id = agentIdFor(form.name, takenIds);
    const agent = formToAgent(form, id, new Date().toISOString());
    add(agent);
    addSkills(agent.skills);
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
