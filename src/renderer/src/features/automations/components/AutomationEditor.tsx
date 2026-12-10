import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, Automation } from '@/domain';
import { toast } from '@/design-system/primitives';
import { useHotkey } from '@/shared/hooks/use-hotkey';
import { defaultExtras, draftFromAutomation, sameDraft, type AutomationDraft } from '../lib/draft';
import { useAutomationsStore } from '../store/automations-store';
import { AutomationForm } from './AutomationForm';
import { RunsPanel } from './RunsPanel';
import { SaveBar } from './SaveBar';
import { storedTriggerLabel } from './stored-trigger-label';
import { useSaveBarClearance } from './use-save-bar-clearance';

export interface AutomationEditorProps {
  automation: Automation;
  agents: Agent[];
}

/** Two columns: the editable configuration (Save/Discard when dirty) and the runs. */
export function AutomationEditor({ automation, agents }: AutomationEditorProps) {
  const { t } = useTranslation('automations');
  const extras = useAutomationsStore((state) => state.extras[automation.id]);
  const save = useAutomationsStore((state) => state.save);
  const saved = useMemo(
    () => draftFromAutomation(automation, extras ?? defaultExtras(automation)),
    [automation, extras],
  );
  const [draft, setDraft] = useState<AutomationDraft>(saved);
  const dirty = !sameDraft(draft, saved);

  const onSave = useCallback(() => {
    if (!dirty) return;
    save(automation.id, draft, storedTriggerLabel(draft));
    // Re-read what was stored so equivalent forms (e.g. a one-day custom schedule) aren't "dirty".
    const state = useAutomationsStore.getState();
    const stored = state.automations.find((item) => item.id === automation.id);
    const storedExtras = state.extras[automation.id];
    if (stored && storedExtras) setDraft(draftFromAutomation(stored, storedExtras));
    toast({ title: t('toast.saved'), tone: 'success', duration: 2500 });
  }, [automation.id, dirty, draft, save, t]);

  useHotkey('mod+s', onSave, dirty);
  const column = useRef<HTMLDivElement>(null);
  useSaveBarClearance(column, dirty);

  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-8 @4xl:grid-cols-[minmax(0,1fr)_minmax(320px,1fr)] @6xl:grid-cols-[minmax(0,620px)_minmax(0,1fr)]">
        <div ref={column} className="min-w-0">
          <AutomationForm
            draft={draft}
            onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
            agents={agents}
            automationId={automation.id}
          />
          <SaveBar dirty={dirty} onSave={onSave} onDiscard={() => setDraft(saved)} />
        </div>
        <div className="min-w-0 @4xl:sticky @4xl:top-0 @4xl:self-start">
          <RunsPanel automation={automation} />
        </div>
      </div>
    </div>
  );
}
