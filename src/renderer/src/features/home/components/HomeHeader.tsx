import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDates } from '@/shared/preferences';
import { Link } from 'react-router';
import { Reveal } from '@/design-system/motion';
import { Button } from '@/design-system/primitives';
import { dayPart, firstName, type TightestLimit } from '../lib/summary';
import { quietLink } from '../lib/styles';
import { LimitFact } from './LimitFact';

export interface HomeHeaderProps {
  name: string;
  now: Date;
  needsYou: number;
  working: number;
  /** Money billed today, already written out: "—" when no call has a price. */
  cost: string;
  /** The plan limit closest to running out, if any provider has one. */
  limit?: TightestLimit;
}

/** Greeting, date and the day in one sentence: what needs you, who works, spend and plan limit. */
export function HomeHeader({ name, now, needsYou, working, cost, limit }: HomeHeaderProps) {
  const { t, i18n } = useTranslation('home');
  const dates = useDates();
  const date = dates.words(now, { weekday: 'long', month: 'long', day: 'numeric' });
  const day = date.charAt(0).toLocaleUpperCase(i18n.language) + date.slice(1);
  const facts = [
    needsYou ? (
      <span className="font-medium text-fg">{t('summary.needsYou', { count: needsYou })}</span>
    ) : (
      t('summary.nothingNeedsYou')
    ),
    working ? t('summary.working', { count: working }) : t('summary.noneWorking'),
    <Link to="/reports" className={quietLink}>
      {t('summary.spent', { cost })}
    </Link>,
    limit ? <LimitFact limit={limit} /> : null,
  ].filter(Boolean);

  return (
    <Reveal>
      <header className="flex items-center justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-fg">
            {t(`greeting.${dayPart(dates.hourOf(now))}`, { name: firstName(name) })}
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
        <Button asChild variant="primary" className="shrink-0" icon={<Plus strokeWidth={1.75} />}>
          <Link to="/tasks?new=1">{t('actions.newTask')}</Link>
        </Button>
      </header>
    </Reveal>
  );
}
