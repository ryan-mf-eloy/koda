import { SkillImport } from './SkillImport';
import { Plus } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { conceptIcons } from '@/design-system/icons';
import { Mascot, MascotLoader } from '@/design-system/mascots';
import { Reveal } from '@/design-system/motion';
import {
  Button,
  EmptyState,
  Page,
  PageBody,
  PageHeader,
  SearchInput,
} from '@/design-system/primitives';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { librarySections, type LibraryFilter } from '../lib/skills';
import { useSkillsStore } from '../store/skills-store';
import { useAgentList } from '../store/use-agents';
import { SkillEditorDrawer } from './SkillEditorDrawer';
import { SkillFilterPills } from './SkillFilterPills';
import { SkillSectionView } from './SkillSectionView';
import { SkillsSidePanel } from './SkillsSidePanel';
import { useSkillLibrary } from './use-skill-library';
import { Retry } from '../common/Retry';
import { useSkillMeta } from './use-skill-meta';

const SkillIcon = conceptIcons.skill;

const curious = { seed: 'skills-none', shape: 'drop', hue: 'iris', accessory: 'glasses' } as const;

/** `/agents/skills`: the workspace skill library and every agent's own skills. */
export function SkillsLibraryPage() {
  const { t } = useTranslation('agents');
  usePageTab({ title: t('skills.title'), icon: <SkillIcon strokeWidth={1.75} /> });
  const { ready, unavailable, skills, refetch } = useSkillLibrary();
  const agentList = useAgentList();
  const agents = agentList.data ?? [];
  const openNew = useSkillsStore((state) => state.openNew);
  const openSkill = useSkillsStore((state) => state.openSkill);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const selected = params.get('skill');
  useEffect(() => {
    if (selected) openSkill(selected);
  }, [selected, openSkill]);
  const meta = useSkillMeta(agents);
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [query, setQuery] = useState('');

  const loaded = ready && agentList.status === 'ready';
  const sections = librarySections(
    skills,
    agents.map((agent) => agent.id),
    filter,
    query,
  );

  return (
    <Page>
      <PageHeader
        title={t('skills.title')}
        back={{ label: t('editor.backToAgents'), onClick: () => void navigate('/agents') }}
      />
      {loaded ? (
        <PageBody maxWidth="lg" className="@container flex flex-col gap-6 px-8 pt-8 pb-12">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-2xl font-semibold">{t('skills.hero.title')}</h2>
              <p className="text-sm text-fg-secondary">{t('skills.hero.description')}</p>
            </div>
            <div className="flex items-center gap-2">
              <SkillImport agents={agents} />
              <Button
                variant="primary"
                icon={<Plus strokeWidth={1.75} />}
                onClick={() => openNew({ scope: 'global' })}
              >
                {t('skills.new')}
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <SearchInput
              value={query}
              onValueChange={setQuery}
              placeholder={t('skills.search')}
              aria-label={t('skills.search')}
              clearLabel={t('common:actions.clear')}
              size="lg"
              containerClassName="rounded-full px-4 h-control-xl"
            />
            <SkillFilterPills value={filter} onValueChange={setFilter} />
          </div>

          {sections.length > 0 ? (
            <div className="flex flex-col gap-10 pt-2">
              {sections.map((section, index) => (
                <Reveal key={`${filter}-${section.id}`} index={index}>
                  <SkillSectionView
                    section={section}
                    agents={agents}
                    meta={meta}
                    onOpen={(skill) => openSkill(skill.id)}
                  />
                </Reveal>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<Mascot spec={curious} mood="thinking" size="xl" />}
              title={
                query.trim()
                  ? t('skills.noResults.title', { query: query.trim() })
                  : t('skills.emptyFilter.title')
              }
              description={
                query.trim()
                  ? t('skills.noResults.description')
                  : t('skills.emptyFilter.description')
              }
              action={
                <Button
                  variant="primary"
                  icon={<Plus strokeWidth={1.75} />}
                  onClick={() => openNew({ scope: 'global' })}
                >
                  {t('skills.new')}
                </Button>
              }
            />
          )}
        </PageBody>
      ) : unavailable ? (
        <Retry retry={refetch} />
      ) : (
        <div className="flex flex-1 items-center justify-center">
          <MascotLoader variant="page" label={t('skills.loading')} />
        </div>
      )}
      <SkillEditorDrawer agents={agents} />
      {loaded ? (
        <RightPanelContent kind="overview">
          <SkillsSidePanel skills={skills} />
        </RightPanelContent>
      ) : null}
    </Page>
  );
}
