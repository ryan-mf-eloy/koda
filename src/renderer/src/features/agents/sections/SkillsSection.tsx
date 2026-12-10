import { Library, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Skill } from '@/domain';
import {
  Badge,
  Button,
  EmptyState,
  Switch,
  toast,
  type BadgeTone,
} from '@/design-system/primitives';
import { useDraft } from '../store/draft-context';
import { SectionFrame } from './SectionFrame';

const sourceTone: Record<Skill['source'], BadgeTone> = {
  'built-in': 'neutral',
  library: 'info',
  agent: 'ai',
};

export function SkillsSection() {
  const { t } = useTranslation('agents');
  const skills = useDraft((state) => state.draft.skills);
  const name = useDraft((state) => state.draft.name);
  const set = useDraft((state) => state.set);
  const enabled = skills.filter((skill) => skill.enabled).length;

  const newSkill = () => {
    const skill: Skill = {
      id: `sk-${Date.now().toString(36)}`,
      name: `new-skill-${skills.length + 1}`,
      description: t('skills.newDescription'),
      enabled: true,
      source: 'agent',
    };
    set('skills', [...skills, skill]);
  };

  return (
    <SectionFrame
      section="skills"
      actions={
        <>
          <Button
            size="sm"
            variant="ghost"
            icon={<Library strokeWidth={1.75} />}
            onClick={() => toast({ title: t('skills.libraryToast') })}
          >
            {t('skills.browse')}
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
      {skills.length === 0 ? (
        <EmptyState
          size="sm"
          className="rounded-lg border border-dashed border-line"
          title={t('skills.emptyTitle')}
          description={t('skills.emptyHint', { name })}
        />
      ) : (
        <>
          <p className="-mt-2 text-xs text-fg-muted tabular">
            {t('skills.enabledCount', { count: enabled, total: skills.length })}
          </p>
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
            {skills.map((skill) => (
              <li key={skill.id} className="flex min-h-14 items-center gap-4 px-3 py-2.5">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-mono text-sm">{skill.name}</span>
                    <Badge size="sm" tone={sourceTone[skill.source]}>
                      {t(`skills.source.${skill.source}`)}
                    </Badge>
                  </div>
                  <span className="truncate text-xs text-fg-muted">{skill.description}</span>
                </div>
                <Switch
                  checked={skill.enabled}
                  aria-label={skill.name}
                  onCheckedChange={(value) =>
                    set(
                      'skills',
                      skills.map((item) =>
                        item.id === skill.id ? { ...item, enabled: value } : item,
                      ),
                    )
                  }
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </SectionFrame>
  );
}
