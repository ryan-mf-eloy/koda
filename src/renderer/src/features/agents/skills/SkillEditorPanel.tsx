import { CopyPlus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Skill } from '@/domain';
import type { AgentView } from '@/services';
import {
  Button,
  ConfirmDialog,
  Drawer,
  DrawerClose,
  IconButton,
  toast,
} from '@/design-system/primitives';
import type { SkillPlacement } from '../lib/skills';
import { newSkillId, useSkillsStore, type SkillEditorTarget } from '../store/skills-store';
import { DeleteSkillDialog } from './DeleteSkillDialog';
import { SkillFormFields } from './SkillFormFields';
import { SkillMenu } from './SkillMenu';
import { SkillReadView } from './SkillReadView';
import { SkillTile } from './SkillTile';
import { useSkillActions, type DisableForAgent } from './use-skill-actions';
import { useSkillForm } from './use-skill-form';
import { useSkillMeta } from './use-skill-meta';

export interface SkillEditorPanelProps {
  target: SkillEditorTarget;
  open: boolean;
  agents: AgentView[];
  disableFor?: DisableForAgent;
}

const globalPlacement: SkillPlacement = { scope: 'global' };

/** Right drawer that creates, edits or (for built-in skills) shows one skill. */
export function SkillEditorPanel({ target, open, agents, disableFor }: SkillEditorPanelProps) {
  const { t } = useTranslation('agents');
  const skills = useSkillsStore((state) => state.skills);
  const save = useSkillsStore((state) => state.save);
  const closeEditor = useSkillsStore((state) => state.closeEditor);
  const [initialSkill] = useState<Skill | undefined>(() =>
    target.kind === 'edit' ? skills.find((item) => item.id === target.id) : undefined,
  );
  const skill = initialSkill
    ? (skills.find((item) => item.id === initialSkill.id) ?? initialSkill)
    : undefined;
  const state = useSkillForm(
    skill,
    target.kind === 'new' ? target.placement : globalPlacement,
    skills,
  );
  const actions = useSkillActions(agents, disableFor);
  const meta = useSkillMeta(agents);
  const [discarding, setDiscarding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const builtIn = skill?.source === 'built-in';
  const editable = !builtIn;

  const requestClose = () => (editable && state.dirty ? setDiscarding(true) : closeEditor());

  const onSave = () => {
    state.submit();
    if (!state.valid) return;
    const now = new Date().toISOString();
    const { form } = state;
    const next: Skill = skill
      ? { ...skill, ...form, updatedAt: now }
      : { id: newSkillId(), ...form, source: 'custom', updatedAt: now };
    if (next.scope === 'global') delete next.agentId;
    save(next);
    closeEditor();
    toast({
      tone: 'success',
      title: t(skill ? 'skills.toast.saved' : 'skills.toast.created', { title: next.title }),
    });
  };

  const title = skill?.title || state.form.title || t('skills.editor.newTitle');
  const subtitle = skill ? meta(skill) : t('skills.editor.newHint');

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={(next) => (next ? undefined : requestClose())}
        title={title}
        width={580}
        closeLabel={t('common:actions.close')}
        bodyClassName="px-6 py-5"
        header={
          <header className="flex items-center gap-3.5 border-b border-line px-6 pt-5 pb-4">
            <SkillTile />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-lg font-medium">{title}</span>
              <span className="truncate text-sm text-fg-secondary">{subtitle}</span>
            </div>
            <DrawerClose asChild>
              <IconButton label={t('common:actions.close')} size="sm" className="-mr-1 self-start">
                <X strokeWidth={1.75} />
              </IconButton>
            </DrawerClose>
          </header>
        }
        footer={
          <>
            {skill ? (
              <span className="mr-auto">
                <SkillMenu
                  skill={skill}
                  agents={agents}
                  dirty={state.dirty}
                  onDuplicate={() => actions.duplicate(skill)}
                  onCopyToAgent={(agentId) => actions.copyToAgent(skill, agentId)}
                  onMove={(agentId) => {
                    const moved = actions.move(
                      skill,
                      agentId ? { scope: 'agent', agentId } : { scope: 'global' },
                    );
                    if (moved) useSkillsStore.getState().openSkill(skill.id);
                  }}
                  onDelete={() => setDeleting(true)}
                />
              </span>
            ) : null}
            {builtIn && skill ? (
              <Button
                variant="primary"
                icon={<CopyPlus strokeWidth={1.75} />}
                onClick={() => actions.duplicate(skill)}
              >
                {t('skills.editor.customise')}
              </Button>
            ) : (
              <>
                <Button variant="ghost" onClick={requestClose}>
                  {t('common:actions.cancel')}
                </Button>
                <Button
                  variant="primary"
                  onClick={onSave}
                  disabled={skill !== undefined && !state.dirty}
                >
                  {skill ? t('common:actions.save') : t('skills.editor.create')}
                </Button>
              </>
            )}
          </>
        }
      >
        {builtIn && skill ? (
          <SkillReadView skill={skill} />
        ) : (
          <SkillFormFields state={state} agents={agents} />
        )}
      </Drawer>
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title={t('skills.discard.title')}
        description={t('skills.discard.description')}
        confirmLabel={t('common:actions.discard')}
        cancelLabel={t('skills.discard.keep')}
        closeLabel={t('common:actions.close')}
        tone="danger"
        onConfirm={() => {
          setDiscarding(false);
          closeEditor();
        }}
      />
      <DeleteSkillDialog
        skill={skill}
        agents={agents}
        open={deleting}
        onOpenChange={setDeleting}
        onConfirm={() => {
          if (skill) actions.destroy(skill);
          setDeleting(false);
          closeEditor();
        }}
      />
    </>
  );
}
