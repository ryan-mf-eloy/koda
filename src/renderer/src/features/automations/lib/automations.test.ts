import i18next from 'i18next';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Automation, AutomationRun } from '@/domain';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { useAutomationsStore, RUN_NOW_MS } from '../store/automations-store';
import { applyDraft, defaultExtras, draftFromAutomation } from './draft';
import {
  describeSchedule,
  nextRun,
  nextRuns,
  parseCron,
  scheduleChip,
  toCron,
  type ScheduleSpec,
} from './schedule';
import { compactUntil, formatNextRun, overview, recentRuns, successRate } from './stats';
import { templateDraft } from './templates';

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en: { automations: en }, 'pt-BR': { automations: ptBR } },
    interpolation: { escapeValue: false },
  });
});

const tEn = () => i18n.getFixedT('en');
const tPt = () => i18n.getFixedT('pt-BR');

const spec = (patch: Partial<ScheduleSpec>): ScheduleSpec => ({
  preset: 'weekdays',
  hour: 9,
  minute: 0,
  days: [1, 2, 3, 4, 5],
  timezone: 'America/Sao_Paulo',
  ...patch,
});

describe('schedule sentence', () => {
  it('describes each preset in English', () => {
    const t = tEn();
    expect(describeSchedule(spec({}), t, 'en')).toBe('Runs on weekdays at 9:00 AM (São Paulo)');
    expect(describeSchedule(spec({ preset: 'daily', hour: 7 }), t, 'en')).toBe(
      'Runs every day at 7:00 AM (São Paulo)',
    );
    expect(describeSchedule(spec({ preset: 'hourly', minute: 5 }), t, 'en')).toBe(
      'Runs every hour at :05',
    );
    expect(
      describeSchedule(
        spec({ preset: 'weekly', days: [1], hour: 14, minute: 30, timezone: 'Europe/Lisbon' }),
        t,
        'en',
      ),
    ).toBe('Runs every Monday at 2:30 PM (Lisbon)');
    expect(describeSchedule(spec({ preset: 'custom', days: [5, 1, 3] }), t, 'en')).toBe(
      'Runs on Mon, Wed, and Fri at 9:00 AM (São Paulo)',
    );
    expect(describeSchedule(spec({ preset: 'custom', days: [] }), t, 'en')).toBe(
      'Pick at least one day',
    );
  });

  it('localizes time format, weekdays and wording', () => {
    const t = tPt();
    expect(describeSchedule(spec({}), t, 'pt-BR')).toBe(
      'Executa em dias úteis às 09:00 (São Paulo)',
    );
    expect(describeSchedule(spec({ preset: 'weekly', days: [3], hour: 6 }), t, 'pt-BR')).toBe(
      'Executa toda quarta-feira às 06:00 (São Paulo)',
    );
  });

  it('builds short chips', () => {
    expect(scheduleChip(spec({}), tEn(), 'en')).toBe('Weekdays 9:00 AM');
    expect(scheduleChip(spec({ preset: 'weekly', days: [1], hour: 8 }), tEn(), 'en')).toBe(
      'Mon 8:00 AM',
    );
    expect(scheduleChip(spec({ preset: 'daily', hour: 7 }), tPt(), 'pt-BR')).toBe('Diário 07:00');
  });
});

describe('cron', () => {
  it('round-trips every preset', () => {
    for (const cron of ['15 * * * *', '0 7 * * *', '0 9 * * 1-5', '0 8 * * 1', '30 18 * * 1,3,5']) {
      expect(toCron(parseCron(cron))).toBe(cron);
    }
  });

  it('falls back to weekdays 9:00 for unknown expressions', () => {
    expect(parseCron('*/5 * 1 * *').preset).toBe('weekdays');
  });
});

describe('next run', () => {
  // Wednesday 10 Dec 2026, 10:30 local time.
  const from = new Date(2026, 11, 9, 10, 30);

  it('finds the next weekday slot', () => {
    expect(nextRun(spec({}), from)).toEqual(new Date(2026, 11, 10, 9, 0));
    const friday = new Date(2026, 11, 11, 9, 30);
    expect(nextRun(spec({}), friday)).toEqual(new Date(2026, 11, 14, 9, 0));
  });

  it('handles hourly and later-today schedules', () => {
    expect(nextRun(spec({ preset: 'hourly', minute: 45 }), from)).toEqual(
      new Date(2026, 11, 9, 10, 45),
    );
    expect(nextRun(spec({ preset: 'daily', hour: 18 }), from)).toEqual(
      new Date(2026, 11, 9, 18, 0),
    );
  });

  it('returns nothing for a custom schedule with no days', () => {
    expect(nextRun(spec({ preset: 'custom', days: [] }), from)).toBeUndefined();
    expect(nextRuns(spec({ preset: 'weekly', days: [1] }), from, 3)).toHaveLength(3);
  });

  it('formats the distance compactly', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    expect(compactUntil('2026-12-10T12:25:00Z', now)).toBe('25m');
    expect(compactUntil('2026-12-11T07:00:00Z', now)).toBe('19h');
    expect(compactUntil('2026-12-14T12:00:00Z', now)).toBe('4d');
    expect(compactUntil('2026-12-10T11:00:00Z', now)).toBeNull();
    expect(formatNextRun('2026-12-11T07:00:00Z', tEn(), now)).toBe('in 19h');
    expect(formatNextRun('2026-12-11T07:00:00Z', tPt(), now)).toBe('em 19h');
    expect(formatNextRun('2026-12-10T11:00:00Z', tEn(), now)).toBe('now');
  });
});

const run = (status: AutomationRun['status'], minutesAgo = 60): AutomationRun => ({
  id: `r-${Math.random()}`,
  startedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  durationSeconds: 30,
  status,
  summary: 'ok',
  tokens: 1000,
  costUsd: 0.01,
});

describe('stats', () => {
  it('ignores skipped and running runs in the success rate', () => {
    expect(successRate([run('success'), run('failed'), run('skipped'), run('running')])).toBe(0.5);
    expect(successRate([run('skipped')])).toBeUndefined();
  });

  it('summarises the last 7 days', () => {
    const automations = [
      { enabled: true, runs: [run('success'), run('success'), run('failed', 60 * 24 * 10)] },
      { enabled: false, runs: [run('failed')] },
    ] as Automation[];
    expect(overview(automations)).toEqual({ active: 1, runsThisWeek: 3, successRate: 2 / 3 });
  });

  it('orders sparkline runs oldest first', () => {
    const runs = [run('success', 10), run('failed', 30), run('success', 20)];
    expect(recentRuns(runs, 2).map((item) => item.status)).toEqual(['success', 'success']);
  });
});

describe('drafts and store', () => {
  const automation: Automation = {
    id: 'auto-x',
    name: 'Digest',
    description: '',
    agentId: 'nova',
    trigger: { kind: 'schedule', cron: '0 9 * * 1-5', label: 'Weekdays 9:00 AM' },
    prompt: 'Summarize',
    destination: { kind: 'conversation', label: 'Nova' },
    enabled: true,
    runs: [run('success')],
    createdAt: new Date().toISOString(),
  };

  afterEach(() => {
    vi.useRealTimers();
    useAutomationsStore.setState({ automations: [], extras: {}, seeded: false });
  });

  it('round-trips a draft', () => {
    const extras = defaultExtras(automation);
    expect(extras.conversationId).toBe('dm-nova');
    const draft = draftFromAutomation(automation, extras);
    const applied = applyDraft(
      automation,
      { ...draft, schedule: { ...draft.schedule, hour: 8 } },
      'x',
    );
    expect(applied.automation.trigger).toEqual({
      kind: 'schedule',
      cron: '0 8 * * 1-5',
      label: 'x',
    });
  });

  it('keeps prompt variables literal in templates', () => {
    expect(templateDraft('digest', tEn()).prompt).toContain('{{last_run}}');
    expect(templateDraft('blank', tEn()).name).toBe('');
  });

  it('runs now: adds a running entry that finishes by itself', () => {
    vi.useFakeTimers();
    useAutomationsStore.getState().seed([automation]);
    const id = useAutomationsStore.getState().runNow('auto-x');
    const first = () => useAutomationsStore.getState().automations[0]!.runs[0]!;
    expect(first().id).toBe(id);
    expect(first().status).toBe('running');
    expect(useAutomationsStore.getState().runNow('auto-x')).toBeUndefined();
    vi.advanceTimersByTime(RUN_NOW_MS);
    expect(first().status).toBe('success');
    expect(first().tokens).toBeGreaterThan(0);
  });

  it('pausing clears the next run', () => {
    useAutomationsStore.getState().seed([automation]);
    expect(useAutomationsStore.getState().automations[0]!.nextRunAt).toBeDefined();
    useAutomationsStore.getState().setEnabled('auto-x', false);
    expect(useAutomationsStore.getState().automations[0]!.nextRunAt).toBeUndefined();
  });
});
