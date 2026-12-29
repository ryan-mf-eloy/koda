import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/design-system/primitives';
import { runCommand, type AgentView } from '@/services';
import { useHotkey } from '@/shared/hooks/use-hotkey';
import type { AutomationDetail } from '../data/use-automations';
import { draftFromAutomation, draftProblem, sameDraft, toPatch } from '../lib/draft';
import { AuthorNote } from './AuthorNote';
import { AutomationForm } from './AutomationForm';
import { PausedNote } from './PausedNote';
import { PermissionsPanel } from './PermissionsPanel';
import { RunsPanel, type RunsQuery } from './RunsPanel';
import { SaveBar } from './SaveBar';
import { storedTriggerLabel } from './stored-trigger-label';
import { useSaveBarClearance } from './use-save-bar-clearance';

export interface AutomationEditorProps {
  automation: AutomationDetail;
  agents: AgentView[];
  runs: RunsQuery;
}

/** Two columns: the editable configuration (Save/Discard when dirty) and the runs. */
export function AutomationEditor({ automation, agents, runs }: AutomationEditorProps) {
  const { t } = useTranslation('automations');
  const stored = useMemo(() => draftFromAutomation(automation), [automation]);
  // The form edits a copy of what it was opened on. A change from elsewhere replaces the copy only
  // while nothing is typed; else Save sends the fields that this person changed, and no others.
  const [base, setBase] = useState(stored);
  const [draft, setDraft] = useState(stored);
  const [saving, setSaving] = useState(false);
  const dirty = !sameDraft(base, draft);
  if (!dirty && !saving && base !== stored) {
    setBase(stored);
    setDraft(stored);
  }
  const problem = draftProblem(draft);
  const agent = agents.find((item) => item.coreId === automation.agentId);

  const onSave = useCallback(async () => {
    if (!dirty || problem || saving) return;
    setSaving(true);
    try {
      const row = await runCommand('automations.update', {
        id: automation.id as `aut_${string}`,
        patch: toPatch(base, draft, storedTriggerLabel(draft)),
      });
      // What was stored, so that equivalent forms (a one-day custom schedule) are not "dirty".
      const saved = draftFromAutomation(row);
      setBase(saved);
      setDraft(saved);
      toast({ title: t('toast.saved'), tone: 'success', duration: 2500 });
    } catch {
      // The data layer said why. The draft stays as it is.
    } finally {
      setSaving(false);
    }
  }, [automation.id, base, dirty, draft, problem, saving, t]);

  useHotkey('mod+s', () => void onSave(), dirty);
  const column = useRef<HTMLDivElement>(null);
  useSaveBarClearance(column, dirty);

  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-8 @4xl:grid-cols-[minmax(0,1fr)_minmax(320px,1fr)] @6xl:grid-cols-[minmax(0,620px)_minmax(0,1fr)]">
        <div ref={column} className="flex min-w-0 flex-col gap-5">
          <PausedNote automation={automation} />
          {automation.author === 'agent' ? (
            <AuthorNote
              id={automation.id}
              name={automation.name}
              text={automation.prompt}
              trigger={automation.trigger}
              agentName={agent?.name}
            />
          ) : null}
          <AutomationForm
            draft={draft}
            onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
            agents={agents}
            automation={automation}
          />
          <PermissionsPanel automationId={automation.id} agent={agent} />
          <SaveBar
            dirty={dirty}
            problem={problem ? t(problem) : undefined}
            saving={saving}
            onSave={() => void onSave()}
            onDiscard={() => setDraft(base)}
          />
        </div>
        <div className="min-w-0 @4xl:sticky @4xl:top-0 @4xl:self-start">
          <RunsPanel automation={automation} query={runs} />
        </div>
      </div>
    </div>
  );
}
