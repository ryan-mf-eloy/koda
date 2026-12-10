import { BookmarkPlus, Copy, MessageSquare, Ellipsis, Pause, Play, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import {
  Button,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  StatusDot,
  toast,
} from '@/design-system/primitives';
import { Mascot } from '@/design-system/mascots';
import { useAgentLive } from '@/shared/agents';
import { agentToTemplate } from '../lib/creation';
import { moodTone } from '../lib/moods';
import { ownSkills } from '../lib/skills';
import { TemplateNameDialog } from '../list/TemplateNameDialog';
import { useSaveTemplate } from '../list/use-save-template';
import type { EditorSection } from '../lib/sections';
import { agentIdFor, useAgentsStore } from '../store/agents-store';
import { useDraft } from '../store/draft-context';
import { useAgentList } from '../store/use-agents';
import { DeleteAgentDialog } from '../sections/DeleteAgentDialog';
import { useSkillLibrary } from '../skills/use-skill-library';
import { InlineName } from './InlineName';
import { roleLabel } from '@/shared/lib/role-label';

export interface EditorHeaderProps {
  onSelectSection: (section: EditorSection) => void;
}

export function EditorHeader({ onSelectSection }: EditorHeaderProps) {
  const { t } = useTranslation('agents');
  const navigate = useNavigate();
  const draft = useDraft((state) => state.draft);
  const original = useDraft((state) => state.original);
  const setField = useDraft((state) => state.set);
  const agents = useAgentList();
  const create = useAgentsStore((state) => state.create);
  const paused = useAgentsStore((state) => state.paused.includes(original.id));
  const togglePaused = useAgentsStore((state) => state.togglePaused);
  // What the agent is doing now (by its saved id), with the draft's record as the fallback.
  const live = useAgentLive({ ...draft, id: original.id });
  const [deleting, setDeleting] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const library = useSkillLibrary();
  const saveTemplate = useSaveTemplate();

  // Saves what is on screen, unsaved edits included: the user is looking at it.
  const saveAsTemplate = (name: string) => {
    const skills = ownSkills(library.skills, original.id).map((skill) => skill.name);
    saveTemplate({
      ...agentToTemplate(draft, new Date().toISOString(), skills),
      name,
    });
  };

  const duplicate = () => {
    const ids = (agents.data ?? []).map((agent) => agent.id);
    const name = t('editor.copyName', { name: draft.name });
    const id = agentIdFor(name, ids);
    create({
      ...draft,
      id,
      name,
      mood: 'idle',
      mascot: { ...draft.mascot, seed: id },
      createdAt: new Date().toISOString(),
    });
    toast({ tone: 'success', title: t('editor.duplicated', { name }) });
    navigate(`/agents/${id}?section=identity`);
  };

  return (
    <header className="flex shrink-0 items-center gap-4 border-b border-line px-6 py-4">
      <button
        type="button"
        onClick={() => onSelectSection('identity')}
        aria-label={t('editor.editLook')}
        className="rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Mascot spec={draft.mascot} mood={paused ? 'sleeping' : live.mood} size={56} />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <InlineName value={draft.name} onChange={(name) => setField('name', name)} />
          <span className="min-w-0 truncate text-sm text-fg-muted">{roleLabel(draft.role)}</span>
        </div>
        <p className="flex min-w-0 items-center gap-1.5 text-sm text-fg-secondary">
          <StatusDot
            tone={paused ? 'neutral' : moodTone[live.mood]}
            label={paused ? t('list.paused') : t(`common:mood.${live.mood}`)}
            className="shrink-0"
          />
          <span className="truncate">
            {paused ? t('list.paused') : (live.activity ?? t(`common:mood.${live.mood}`))}
          </span>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button asChild size="sm" variant="secondary" icon={<MessageSquare strokeWidth={1.75} />}>
          <Link to={`/chat/dm-${original.id}`}>{t('actions.chat')}</Link>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={<Copy strokeWidth={1.75} />}
          onClick={duplicate}
          aria-label={t('common:actions.duplicate')}
        >
          {/* Icon only when the window is narrow, so the name keeps its room. */}
          <span className="hidden xl:inline">{t('common:actions.duplicate')}</span>
        </Button>
        <Menu
          align="end"
          trigger={
            <IconButton label={t('common:actions.more')} size="md">
              <Ellipsis strokeWidth={1.75} />
            </IconButton>
          }
        >
          <MenuItem
            icon={<BookmarkPlus strokeWidth={1.75} />}
            onSelect={() => setSavingTemplate(true)}
          >
            {t('editor.saveTemplate')}
          </MenuItem>
          <MenuItem
            icon={paused ? <Play strokeWidth={1.75} /> : <Pause strokeWidth={1.75} />}
            onSelect={() => {
              togglePaused(original.id);
              toast({
                title: t(paused ? 'editor.resumed' : 'editor.pausedToast', { name: draft.name }),
              });
            }}
          >
            {paused ? t('common:actions.resume') : t('common:actions.pause')}
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            tone="danger"
            icon={<Trash2 strokeWidth={1.75} />}
            onSelect={() => setDeleting(true)}
          >
            {t('common:actions.delete')}
          </MenuItem>
        </Menu>
      </div>
      <DeleteAgentDialog open={deleting} onOpenChange={setDeleting} />
      <TemplateNameDialog
        open={savingTemplate}
        onOpenChange={setSavingTemplate}
        title={t('templates.saveTitle')}
        description={t('templates.saveDescription', { name: draft.name })}
        initialName={draft.name}
        confirmLabel={t('templates.saveAction')}
        onSubmit={saveAsTemplate}
      />
    </header>
  );
}
