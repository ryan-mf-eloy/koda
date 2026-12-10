import type { Automation } from '@/domain';
import type { AutomationExtras } from './draft';
import { nextRuns, parseCron } from './schedule';

export interface UpcomingRun {
  automation: Automation;
  at: Date;
}

/** The next `count` scheduled runs across all enabled automations, soonest first. */
export function upcomingRuns(
  automations: Automation[],
  extras: Record<string, AutomationExtras>,
  now: Date = new Date(),
  count = 5,
): UpcomingRun[] {
  return automations
    .filter((automation) => automation.enabled && automation.trigger.kind === 'schedule')
    .flatMap((automation) => {
      const trigger = automation.trigger as Extract<Automation['trigger'], { kind: 'schedule' }>;
      const spec = parseCron(trigger.cron, extras[automation.id]?.timezone);
      return nextRuns(spec, now, count).map((at) => ({ automation, at }));
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, count);
}
