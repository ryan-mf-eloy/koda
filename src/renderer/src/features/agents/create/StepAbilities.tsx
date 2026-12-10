import { Link2, Plus, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, FileDrop, IconButton, Input, Switch } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import type { CreationForm } from '../lib/creation';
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
          <div className="divide-y divide-line rounded-lg border border-line bg-surface">
            {form.skills.map((skill, index) => (
              <label key={skill.id} className="flex h-11 cursor-pointer items-center gap-3 px-3">
                <span className="flex-1 truncate font-mono text-xs">{skill.name}</span>
                <span className="text-2xs text-fg-muted">{t(`skills.source.${skill.source}`)}</span>
                <Switch
                  size="sm"
                  checked={skill.enabled}
                  aria-label={skill.name}
                  onCheckedChange={(enabled) =>
                    onChange({
                      skills: form.skills.map((item, i) =>
                        i === index ? { ...item, enabled } : item,
                      ),
                    })
                  }
                />
              </label>
            ))}
          </div>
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
              onChange={(event) => setLink(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && addLink()}
            />
            <Button variant="secondary" icon={<Plus strokeWidth={1.75} />} onClick={addLink}>
              {t('knowledge.addLink')}
            </Button>
          </div>
          {[
            ...form.files.map((file) => ({
              key: `f-${file.name}`,
              label: file.name,
              meta: formatBytes(file.sizeBytes),
              kind: 'file',
            })),
            ...form.links.map((url) => ({ key: `l-${url}`, label: url, meta: '', kind: 'link' })),
          ].map((item) => (
            <div
              key={item.key}
              className="flex h-row items-center gap-2 rounded-md bg-inset px-2.5 text-sm"
            >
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
          ))}
        </Group>
      </div>
    </div>
  );
}
