import { create } from 'zustand';
import type { Automation, AutomationRun } from '@/domain';
import { averageCost, recentRuns } from '../lib/stats';
import {
  applyDraft,
  defaultExtras,
  type AutomationDraft,
  type AutomationExtras,
} from '../lib/draft';
import { nextRun, parseCron } from '../lib/schedule';

interface AutomationsState {
  automations: Automation[];
  extras: Record<string, AutomationExtras>;
  seeded: boolean;
  seed: (automations: Automation[]) => void;
  setEnabled: (id: string, enabled: boolean) => void;
  save: (id: string, draft: AutomationDraft, triggerLabel: string) => void;
  create: (draft: AutomationDraft, triggerLabel: string) => Automation;
  duplicate: (id: string, name: string) => Automation | undefined;
  remove: (id: string) => void;
  /** Adds a running entry that finishes on its own after ~2s. Returns the run id. */
  runNow: (id: string) => string | undefined;
}

/** How long a simulated "Run now" takes. */
export const RUN_NOW_MS = 2200;

let counter = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++counter}`;

/** Next fire time for scheduled, enabled automations; event/webhook ones keep what they had. */
export function withNextRun(
  automation: Automation,
  extras: AutomationExtras,
  now: Date = new Date(),
): Automation {
  if (!automation.enabled) return { ...automation, nextRunAt: undefined };
  if (automation.trigger.kind !== 'schedule') return { ...automation, nextRunAt: undefined };
  const next = nextRun(parseCron(automation.trigger.cron, extras.timezone), now);
  return { ...automation, nextRunAt: next?.toISOString() };
}

function finishRun(run: AutomationRun, automation: Automation): AutomationRun {
  const finished = automation.runs.filter((item) => item.status === 'success');
  const sample = recentRuns(finished, 5);
  const tokens = sample.length
    ? Math.round(sample.reduce((sum, item) => sum + (item.tokens ?? 0), 0) / sample.length)
    : 4_000;
  return {
    ...run,
    status: 'success',
    durationSeconds: Math.max(
      1,
      Math.round((Date.now() - new Date(run.startedAt).getTime()) / 1000),
    ),
    tokens,
    costUsd: averageCost(sample) ?? 0.02,
    summary: sample.at(-1)?.summary ?? run.summary,
  };
}

export const useAutomationsStore = create<AutomationsState>()((set, get) => ({
  automations: [],
  extras: {},
  seeded: false,
  seed: (automations) => {
    if (get().seeded) return;
    const extras = Object.fromEntries(automations.map((item) => [item.id, defaultExtras(item)]));
    set({
      automations: automations.map((item) => withNextRun(item, extras[item.id]!)),
      extras,
      seeded: true,
    });
  },
  setEnabled: (id, enabled) =>
    set((state) => ({
      automations: state.automations.map((item) =>
        item.id === id
          ? withNextRun({ ...item, enabled }, state.extras[id] ?? defaultExtras(item))
          : item,
      ),
    })),
  save: (id, draft, triggerLabel) =>
    set((state) => {
      const current = state.automations.find((item) => item.id === id);
      if (!current) return state;
      const { automation, extras } = applyDraft(current, draft, triggerLabel);
      return {
        automations: state.automations.map((item) =>
          item.id === id ? withNextRun(automation, extras) : item,
        ),
        extras: { ...state.extras, [id]: extras },
      };
    }),
  create: (draft, triggerLabel) => {
    const blank: Automation = {
      id: uid('auto'),
      name: draft.name,
      description: draft.description,
      agentId: draft.agentId,
      trigger: { kind: 'webhook', label: '' },
      prompt: draft.prompt,
      destination: { kind: 'inbox', label: 'Inbox' },
      enabled: true,
      runs: [],
      createdAt: new Date().toISOString(),
    };
    const { automation, extras } = applyDraft(blank, draft, triggerLabel);
    const created = withNextRun(automation, extras);
    set((state) => ({
      automations: [created, ...state.automations],
      extras: { ...state.extras, [created.id]: extras },
    }));
    return created;
  },
  duplicate: (id, name) => {
    const source = get().automations.find((item) => item.id === id);
    if (!source) return undefined;
    const copy: Automation = {
      ...source,
      id: uid('auto'),
      name,
      enabled: false,
      runs: [],
      nextRunAt: undefined,
      createdAt: new Date().toISOString(),
    };
    set((state) => {
      const index = state.automations.findIndex((item) => item.id === id);
      const automations = [...state.automations];
      automations.splice(index + 1, 0, copy);
      return {
        automations,
        extras: { ...state.extras, [copy.id]: state.extras[id] ?? defaultExtras(source) },
      };
    });
    return copy;
  },
  remove: (id) =>
    set((state) => ({ automations: state.automations.filter((item) => item.id !== id) })),
  runNow: (id) => {
    const automation = get().automations.find((item) => item.id === id);
    if (!automation || automation.runs.some((run) => run.status === 'running')) return undefined;
    const run: AutomationRun = {
      id: uid(`${id}-r`),
      startedAt: new Date().toISOString(),
      durationSeconds: 0,
      status: 'running',
      summary: '',
      tokens: 0,
      costUsd: 0,
    };
    set((state) => ({
      automations: state.automations.map((item) =>
        item.id === id ? { ...item, runs: [run, ...item.runs] } : item,
      ),
    }));
    setTimeout(() => {
      set((state) => ({
        automations: state.automations.map((item) =>
          item.id === id
            ? {
                ...item,
                runs: item.runs.map((entry) =>
                  entry.id === run.id ? finishRun(entry, item) : entry,
                ),
              }
            : item,
        ),
      }));
    }, RUN_NOW_MS);
    return run.id;
  },
}));
