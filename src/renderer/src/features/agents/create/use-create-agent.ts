import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from '@/design-system/primitives';
import { useTranslation } from 'react-i18next';
import {
  agentExtras,
  isValidationError,
  legacyEntityId,
  runCommand,
  setAgentExtras,
  toAgentView,
  toCoreForm,
  type AgentView,
  type CoreAgentDraft,
} from '@/services';
import { formToAgent, type CreationForm, type CreationStep } from '../lib/creation';
import { useSkillsStore } from '../store/skills-store';

/** The success moment stays short: the editor opens right after. */
const CELEBRATE_MS = 1200;
/** The open draft is saved after this much idle time (L10 §4.2, L30 §5.9 row 7). */
export const DRAFT_IDLE_MS = 1_000;

type DraftId = CoreAgentDraft['id'];

/**
 * Saves the creation form as this client's open draft (`agents.saveDraft`) once the user has
 * paused for a second. Nothing is saved before the first change. Returns the draft's id, which
 * `agents.create` clears.
 */
function useDraftAutosave(form: CreationForm, step: CreationStep, stopped: boolean) {
  const draftId = useRef<DraftId | undefined>(undefined);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (stopped) return;
    const timer = window.setTimeout(() => {
      const id = draftId.current;
      void runCommand('agents.saveDraft', {
        ...(id ? { id } : {}),
        step,
        form: toCoreForm(form),
      }).then(
        (saved) => {
          draftId.current = saved.id;
        },
        // A draft is a convenience: a refused one is not worth a message.
        () => undefined,
      );
    }, DRAFT_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [form, step, stopped]);
  return draftId;
}

/**
 * Creates the agent in the Core (`agents.create`, L10 §5.2; with `saveAsTemplate` when asked),
 * plays the success moment, then opens its editor. The form is kept as a draft meanwhile.
 */
export function useCreateAgent(form: CreationForm, step: CreationStep) {
  const { t } = useTranslation('agents');
  const navigate = useNavigate();
  const addSkills = useSkillsStore((state) => state.add);
  const [created, setCreated] = useState<AgentView | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const draftId = useDraftAutosave(form, step, busy || created !== null);

  const create = async (
    current: CreationForm,
    { saveAsTemplate = false }: { saveAsTemplate?: boolean } = {},
  ) => {
    if (busy) return;
    setBusy(true);
    const name = current.name.trim();
    const row = await runCommand('agents.create', {
      form: toCoreForm(current),
      ...(draftId.current ? { draftId: draftId.current } : {}),
      ...(saveAsTemplate && name ? { saveAsTemplate: { name } } : {}),
    }).catch((error: unknown) => {
      // The data layer toasts every refusal but a validation one (the form was checked here).
      if (isValidationError(error))
        toast({ tone: 'danger', title: t('editor.saveFailed', { name }) });
      return undefined;
    });
    setBusy(false);
    if (!row) return;
    const id = legacyEntityId(row.id);
    // Skills and knowledge belong to later milestones (L12, L13): kept by the web demo only.
    const local = formToAgent(current, id, row.createdAt);
    addSkills(local.skills);
    setAgentExtras(row.id, { skills: local.skills, knowledge: local.knowledge });
    const agent = toAgentView(row, agentExtras(row.id));
    setCreated(agent);
    toast({
      tone: 'success',
      title: t('create.toastTitle', { name: agent.name }),
      description: t('create.toastBody'),
    });
    timer.current = window.setTimeout(
      () => void navigate(`/agents/${id}?section=overview`),
      CELEBRATE_MS,
    );
  };

  return { create, created, busy };
}
