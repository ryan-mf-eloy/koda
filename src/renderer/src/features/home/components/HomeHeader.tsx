import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Reveal } from '@/design-system/motion';
import { Button } from '@/design-system/primitives';
import { formatCost } from '@/shared/lib/format';
import { dayPart, firstName } from '../lib/summary';

export interface HomeHeaderProps {
  name: string;
  now: Date;
  needsYou: number;
  working: number;
  costUsd: number;
}

/** Greeting, date and the day in one sentence — the same facts as the areas below. */
export function HomeHeader({ name, now, needsYou, working, costUsd }: HomeHeaderProps) {
  const { t, i18n } = useTranslation('home');
  const date = new Intl.DateTimeFormat(i18n.language, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(now);
  const day = date.charAt(0).toLocaleUpperCase(i18n.language) + date.slice(1);
  const facts = [
    needsYou ? (
      <span className="font-medium text-fg">{t('summary.needsYou', { count: needsYou })}</span>
    ) : (
      t('summary.nothingNeedsYou')
    ),
    working ? t('summary.working', { count: working }) : t('summary.noneWorking'),
    t('summary.spent', { cost: formatCost(costUsd, i18n.language) }),
  ];

  return (
    <Reveal>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-fg">
            {t(`greeting.${dayPart(now.getHours())}`, { name: firstName(name) })}
          </h1>
          <p className="text-sm text-fg-secondary">
            <span className="text-fg-muted">{day}</span>
            {facts.map((fact, index) => (
              <span key={index}>
                <span aria-hidden className="px-1.5 text-fg-muted">
                  ·
                </span>
                {fact}
              </span>
            ))}
          </p>
        </div>
        <Button asChild variant="primary" icon={<Plus strokeWidth={1.75} />}>
          <Link to="/tasks?new=1">{t('actions.newTask')}</Link>
        </Button>
      </header>
    </Reveal>
  );
}
