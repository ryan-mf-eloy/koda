import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { conceptIcons } from '@/design-system/icons';
import { Mascot } from '@/design-system/mascots';
import { Button, EmptyState, SearchInput, Skeleton } from '@/design-system/primitives';
import { librarySkills, ownSkills, toggleSkill } from '../lib/skills';
import { useAgentsStore } from '../store/agents-store';
import { useDraft } from '../store/draft-context';
import { useSkillsStore } from '../store/skills-store';
import { useAgentList } from '../store/use-agents';
import { useApplyNow } from '../store/use-apply-now';
import { SkillEditorDrawer } from '../skills/SkillEditorDrawer';
import { useSkillLibrary } from '../skills/use-skill-library';
import { AgentSkillRow } from './AgentSkillRow';
import { SectionFrame } from './SectionFrame';

/** Past this many skills the section gets a search field. */
const SEARCH_FROM = 8;

const LibraryIcon = conceptIcons.skill;

/** The agent's own skills, then the library with a switch per skill. */
export function SkillsSection() {
  const { t } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);
  const apply = useApplyNow();
  const saveAgent = useAgentsStore((state) => state.save);
  const { ready, skills } = useSkillLibrary();
  const openNew = useSkillsStore((state) => state.openNew);
  const openSkill = useSkillsStore((state) => state.openSkill);
  const list = useAgentList();
  const [query, setQuery] = useState('');

  // The open draft stands in for the saved agent, so counts follow unsaved switches.
  const agents = (list.data ?? []).map((agent) => (agent.id === draft.id ? draft : agent));
  const own = ownSkills(skills, draft.id);
  const library = librarySkills(skills).sort(
    (a, b) => Number(a.source === 'built-in') - Number(b.source === 'built-in'),
  );
  const q = query.trim().toLowerCase();
  const match = (text: string) => text.toLowerCase().includes(q);
  const visible = <T extends { title: string; description: string; name: string }>(items: T[]) =>
    q ? items.filter((s) => match(s.title) || match(s.description) || match(s.name)) : items;
  const enabledCount = library.filter((skill) => !draft.disabledSkills.includes(skill.id)).length;

  const newSkill = () => openNew({ scope: 'agent', agentId: draft.id });

  return (
    <SectionFrame
      section="skills"
      actions={
        <>
          <Button asChild size="sm" variant="ghost" icon={<LibraryIcon strokeWidth={1.75} />}>
            <Link to="/agents/skills">{t('skills.openLibrary')}</Link>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<Plus strokeWidth={1.75} />}
            onClick={newSkill}
          >
            {t('skills.new')}
          </Button>
        </>
      }
    >
      {!ready ? (
        <Skeleton lines={6} />
      ) : (
        <>
          {own.length + library.length > SEARCH_FROM ? (
            <SearchInput
              size="sm"
              value={query}
              onValueChange={setQuery}
              placeholder={t('skills.searchAgent')}
              aria-label={t('skills.searchAgent')}
              clearLabel={t('common:actions.clear')}
              containerClassName="-mt-2"
            />
          ) : null}

          <section aria-labelledby="skills-own" className="flex flex-col gap-2">
            <h3 id="skills-own" className="text-sm font-medium">
              {t('skills.groups.own', { name: draft.name })}
            </h3>
            {own.length === 0 ? (
              <EmptyState
                size="sm"
                className="rounded-lg border border-dashed border-line"
                icon={<Mascot spec={draft.mascot} mood="idle" size="lg" />}
                title={t('skills.emptyTitle', { name: draft.name })}
                description={t('skills.emptyHint')}
                action={
                  <Button size="sm" icon={<Plus strokeWidth={1.75} />} onClick={newSkill}>
                    {t('skills.new')}
                  </Button>
                }
              />
            ) : (
              <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
                {visible(own).map((skill) => (
                  <AgentSkillRow key={skill.id} skill={skill} onOpen={() => openSkill(skill.id)} />
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="skills-library" className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <h3 id="skills-library" className="text-sm font-medium">
                {t('skills.groups.library')}
              </h3>
              <span className="text-xs text-fg-muted tabular">
                {t('skills.enabledCount', { count: enabledCount, total: library.length })}
              </span>
            </div>
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
              {visible(library).map((skill) => (
                <AgentSkillRow
                  key={skill.id}
                  skill={skill}
                  onOpen={() => openSkill(skill.id)}
                  enabled={!draft.disabledSkills.includes(skill.id)}
                  switchLabel={t('skills.toggleLabel', { title: skill.title, name: draft.name })}
                  onEnabledChange={(on) =>
                    set('disabledSkills', toggleSkill(draft.disabledSkills, skill.id, on))
                  }
                />
              ))}
            </ul>
          </section>
        </>
      )}
      <SkillEditorDrawer
        agents={agents}
        disableFor={(agentId, skillId) => {
          if (agentId === draft.id) {
            apply((agent) => ({
              ...agent,
              disabledSkills: toggleSkill(agent.disabledSkills, skillId, false),
            }));
            return;
          }
          const other = agents.find((agent) => agent.id === agentId);
          if (other) {
            saveAgent({
              ...other,
              disabledSkills: toggleSkill(other.disabledSkills, skillId, false),
            });
          }
        }}
      />
    </SectionFrame>
  );
}
