import { Link2, Plus, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { collapse, Presence, useVariants } from '@/design-system/motion';
import { Button, FileDrop, IconButton, Input } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';
import { formatBytes } from '@/shared/lib/format';
import type { CreationForm } from '../lib/creation';
import { librarySkills, toggleSkill } from '../lib/skills';
import { AgentSkillRow } from '../sections/AgentSkillRow';
import { useSkillLibrary } from '../skills/use-skill-library';
import { KnowledgeKindIcon } from '../common/KnowledgeKindIcon';
import { ToolGrantRow } from '../common/ToolGrantRow';
import { StepHeading } from './StepHeading';

export interface StepAbilitiesProps {
  form: CreationForm;
  onChange: (changes: Partial<CreationForm>) => void;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
  );
}

export function StepAbilities({ form, onChange }: StepAbilitiesProps) {
  const { t } = useTranslation('agents');
  const [link, setLink] = useState('');
  const library = librarySkills(useSkillLibrary().skills);
  const reduced = useReducedMotion();
  const row = useVariants(collapse);
  const addLink = () => {
    const value = link.trim();
    if (!value) return;
    onChange({ links: [...form.links, /^https?:\/\//.test(value) ? value : `https://${value}`] });
    setLink('');
  };

  return (
    <div>
      <StepHeading
        title={t('create.abilities.title')}
        description={t('create.abilities.description')}
      />
      <div className="flex flex-col gap-8">
        <Group title={t('sections.tools')}>
          <div className="divide-y divide-line rounded-lg border border-line bg-surface">
            {form.tools.map((grant, index) => (
              <ToolGrantRow
                key={grant.integrationId}
                grant={grant}
                onChange={(next) =>
                  onChange({ tools: form.tools.map((item, i) => (i === index ? next : item)) })
                }
              />
            ))}
          </div>
        </Group>

        <Group title={t('sections.skills')}>
          <p className="-mt-1 text-xs text-fg-muted">{t('skills.createHint')}</p>
          <ul
            className={cn(
              'divide-y divide-line rounded-lg border border-line bg-surface',
              // Skills arriving later (e.g. after Generate) fade in instead of popping.
              !reduced && '[&>li]:animate-fade-in',
            )}
          >
            {form.skills.map((skill) => (
              <AgentSkillRow
                key={skill.name}
                skill={skill}
                trailing={
                  <IconButton
                    size="sm"
                    variant="ghost"
                    label={t('skills.removeOwn', { title: skill.title })}
                    onClick={() =>
                      onChange({ skills: form.skills.filter((item) => item.name !== skill.name) })
                    }
                  >
                    <X strokeWidth={1.75} />
                  </IconButton>
                }
              />
            ))}
            {library.map((skill) => (
              <AgentSkillRow
                key={skill.id}
                skill={skill}
                enabled={!form.disabledSkills.includes(skill.id)}
                switchLabel={skill.title}
                onEnabledChange={(on) =>
                  onChange({ disabledSkills: toggleSkill(form.disabledSkills, skill.id, on) })
                }
              />
            ))}
          </ul>
        </Group>

        <Group title={t('sections.knowledge')}>
          <FileDrop
            size="sm"
            multiple
            title={t('knowledge.dropTitle')}
            hint={t('knowledge.dropHint')}
            onFiles={(files) =>
              onChange({
                files: [
                  ...form.files,
                  ...files.map((file) => ({ name: file.name, sizeBytes: file.size })),
                ],
              })
            }
          />
          <div className="flex gap-2">
            <Input
              containerClassName="flex-1"
              leading={<Link2 strokeWidth={1.75} />}
              value={link}
              placeholder={t('knowledge.linkPlaceholder')}
              aria-label={t('knowledge.linkLabel')}
              onChange={(event) => setLink(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && addLink()}
            />
            <Button variant="secondary" icon={<Plus strokeWidth={1.75} />} onClick={addLink}>
              {t('knowledge.addLink')}
            </Button>
          </div>
          <Presence>
            {[
              ...form.files.map((file) => ({
                key: `f-${file.name}`,
                label: file.name,
                meta: formatBytes(file.sizeBytes),
                kind: 'file',
              })),
              ...form.links.map((url) => ({ key: `l-${url}`, label: url, meta: '', kind: 'link' })),
            ].map((item) => (
              <motion.div
                key={item.key}
                variants={row}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="overflow-hidden"
              >
                <div className="flex h-row items-center gap-2 rounded-md bg-inset px-2.5 text-sm">
                  <KnowledgeKindIcon
                    kind={item.kind === 'link' ? 'link' : 'file'}
                    className="size-3.5"
                  />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{item.label}</span>
                  <span className="text-xs text-fg-muted tabular">{item.meta}</span>
                  <IconButton
                    size="sm"
                    label={t('common:actions.remove')}
                    onClick={() =>
                      onChange({
                        files: form.files.filter((file) => `f-${file.name}` !== item.key),
                        links: form.links.filter((url) => `l-${url}` !== item.key),
                      })
                    }
                  >
                    <X strokeWidth={1.75} />
                  </IconButton>
                </div>
              </motion.div>
            ))}
          </Presence>
        </Group>
      </div>
    </div>
  );
}
