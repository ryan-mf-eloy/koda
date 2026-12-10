import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentTemplate } from '@/domain';
import { Skeleton, Tabs } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { TemplateCard } from './TemplateCard';

type Category = AgentTemplate['category'] | 'all';
const categories: Category[] = [
  'all',
  'engineering',
  'research',
  'product',
  'design',
  'operations',
  'personal',
];

const grid = 'grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4';

export function TemplateGallery() {
  const { t } = useTranslation('agents');
  const [category, setCategory] = useState<Category>('all');
  const templates = useResource(() => services.agents.templates(), []);
  const all = templates.data ?? [];
  const visible = all.filter((template) => category === 'all' || template.category === category);

  return (
    <div className="flex flex-col gap-5">
      <Tabs
        variant="pill"
        size="sm"
        className="self-start overflow-x-auto"
        value={category}
        onValueChange={(value) => setCategory(value as Category)}
        label={t('templates.categoriesLabel')}
        items={categories.map((value) => ({
          value,
          label: t(`templates.categories.${value}`),
          count:
            value === 'all' ? all.length : all.filter((item) => item.category === value).length,
        }))}
      />
      {templates.status !== 'ready' ? (
        <div className={grid}>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-40 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className={grid}>
          {visible.map((template) => (
            <TemplateCard key={template.id} template={template} />
          ))}
        </div>
      )}
    </div>
  );
}
