import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Agent } from '@/domain';
import { Button, Dialog, toast } from '@/design-system/primitives';
import type { AutomationDraft } from '../lib/draft';
import { templateDraft, type TemplateId } from '../lib/templates';
import { useAutomationsStore } from '../store/automations-store';
import { useAutomationsView } from '../store/view-store';
import { AutomationForm } from './AutomationForm';
import { storedTriggerLabel } from './stored-trigger-label';
import { TemplateGrid } from './TemplateGrid';

export interface NewAutomationDialogProps {
  agents: Agent[];
}

/** Templates first, then the same form as the detail page in one column. */
export function NewAutomationDialog({ agents }: NewAutomationDialogProps) {
  const { t } = useTranslation('automations');
  const navigate = useNavigate();
  const open = useAutomationsView((state) => state.newOpen);
  const template = useAutomationsView((state) => state.newTemplate);
  const setOpen = useAutomationsView((state) => state.setNewOpen);
  const create = useAutomationsStore((state) => state.create);
  const [draft, setDraft] = useState<AutomationDraft | null>(null);
  const [seenTemplate, setSeenTemplate] = useState<TemplateId | null>(null);

  if (open && template && template !== seenTemplate) {
    setSeenTemplate(template);
    setDraft(templateDraft(template, t));
  }

  const close = () => {
    setOpen(false);
    setDraft(null);
    setSeenTemplate(null);
  };

  const submit = () => {
    if (!draft) return;
    const named = { ...draft, name: draft.name.trim() || t('newDialog.untitled') };
    const created = create(named, storedTriggerLabel(named));
    toast({ title: t('toast.created', { name: created.name }), tone: 'success' });
    close();
    navigate(`/automations/${created.id}`);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
      title={draft ? draft.name || t('newDialog.title') : t('templates.title')}
      size="lg"
      closeLabel={t('common:actions.close')}
      footer={
        draft ? (
          <>
            <Button
              variant="ghost"
              icon={<ArrowLeft strokeWidth={1.75} />}
              onClick={() => setDraft(null)}
              className="mr-auto"
            >
              {t('newDialog.back')}
            </Button>
            <Button variant="ghost" onClick={close}>
              {t('common:actions.cancel')}
            </Button>
            <Button variant="primary" onClick={submit}>
              {t('newDialog.create')}
            </Button>
          </>
        ) : undefined
      }
    >
      {draft ? (
        <AutomationForm
          draft={draft}
          onChange={(patch) =>
            setDraft((current) => (current ? { ...current, ...patch } : current))
          }
          agents={agents}
          automationId="auto-new"
          className="pt-1"
        />
      ) : (
        <TemplateGrid onPick={(id) => setDraft(templateDraft(id, t))} />
      )}
    </Dialog>
  );
}
