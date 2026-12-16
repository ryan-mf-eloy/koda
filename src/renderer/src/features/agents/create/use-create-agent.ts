import { useEffect, useRef, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { toast } from '@/design-system/primitives';
import { useTranslation } from 'react-i18next';
import {
  agentExtras,
  isValidationError,
  legacyEntityId,
  readQuery,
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
  const draftIdRef = useRef<DraftId | undefined>(undefined);
  const initial = useRef({ form, step });
  const pending = useRef<Promise<void> | undefined>(undefined);
  const [saved, setSaved] = useState<{ form: CreationForm; step: CreationStep } | null>(null);
  useEffect(() => {
    if (stopped || (form === initial.current.form && step === initial.current.step)) return;
    const timer = window.setTimeout(() => {
      const id = draftIdRef.current;
      pending.current = runCommand('agents.saveDraft', {
        ...(id ? { id } : {}),
        step,
        form: toCoreForm(form),
      }).then(
        (saved) => {
          draftIdRef.current = saved.id;
          setSaved({ form, step });
        },
        // A draft is a convenience: a refused one is not worth a message.
        () => undefined,
      );
    }, DRAFT_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [form, step, stopped]);
  return { draftIdRef, pending, draftSaved: saved?.form === form && saved.step === step };
}

/**
 * On entry, reads this client's open draft (`agents.draft`, L10 §2, §9) and offers it to
 * `resume`; when taken, the autosave keeps updating that draft instead of opening another.
 */
function useResumeDraft(
  draftIdRef: RefObject<DraftId | undefined>,
  resume: ((draft: CoreAgentDraft) => boolean) | undefined,
) {
  const resumeRef = useRef(resume);
  useEffect(() => {
    resumeRef.current = resume;
  });
  useEffect(() => {
    if (!resumeRef.current) return;
    let live = true;
    void readQuery('agents.draft', {}).then(
      (draft) => {
        if (live && draft && resumeRef.current?.(draft)) draftIdRef.current = draft.id;
      },
      // No draft to resume is the same as none.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [draftIdRef]);
}

/**
 * Creates the agent in the Core (`agents.create`, L10 §5.2; with `saveAsTemplate` when asked),
 * plays the success moment, then opens its editor. The form is kept as a draft meanwhile.
 */
export function useCreateAgent(
  form: CreationForm,
  step: CreationStep,
  resume?: (draft: CoreAgentDraft) => boolean,
) {
  const { t } = useTranslation('agents');
  const navigate = useNavigate();
  const addSkills = useSkillsStore((state) => state.add);
  const [created, setCreated] = useState<AgentView | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const { draftIdRef, pending, draftSaved } = useDraftAutosave(
    form,
    step,
    busy || created !== null,
  );

  const create = async (
    current: CreationForm,
    { saveAsTemplate = false }: { saveAsTemplate?: boolean } = {},
  ) => {
    if (busy) return;
    setBusy(true);
    await pending.current;
    const name = current.name.trim();
    const row = await runCommand('agents.create', {
      form: toCoreForm(current),
      ...(draftIdRef.current ? { draftId: draftIdRef.current } : {}),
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

  useResumeDraft(draftIdRef, resume);

  return { create, created, busy, draftSaved };
}
