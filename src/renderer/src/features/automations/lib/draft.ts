import type { Automation, RoutineTrigger } from '@/domain';
import { DEFAULT_TIMEZONE, parseCron, toCron, type ScheduleSpec } from './schedule';
import { normalizeSkillTokens } from './prompt-tokens';

export type TriggerKind = RoutineTrigger['kind'];
export type DestinationKind = Automation['destination']['kind'];

/** Integrations an event trigger can listen to, with their events. */
export const eventSources: { id: string; events: string[] }[] = [
  {
    id: 'github',
    events: [
      'issues.opened',
      'pull_request.opened',
      'pull_request.review_requested',
      'workflow_run.failed',
      'release.published',
    ],
  },
  { id: 'linear', events: ['issue.created', 'issue.status_changed'] },
  { id: 'slack', events: ['app_mention', 'message.channels'] },
  { id: 'sentry', events: ['issue.created', 'issue.regressed'] },
  { id: 'gmail', events: ['message.received'] },
  { id: 'stripe', events: ['invoice.payment_failed', 'customer.subscription.deleted'] },
];

/** i18n key of an event's human label. */
export const eventKey = (integration: string, event: string) =>
  `automations:events.${integration}.${event.replace(/\./g, '_')}`;

export const promptVariables = [
  '{{date}}',
  '{{time}}',
  '{{last_run}}',
  '{{event.title}}',
  '{{event.url}}',
  '{{event.author}}',
];

/** What the form edits. Mirrors an automation plus settings the domain type doesn't carry. */
export interface AutomationDraft {
  name: string;
  description: string;
  agentId: string;
  prompt: string;
  triggerKind: TriggerKind;
  schedule: ScheduleSpec;
  event: { integration: string; event: string; filter: string };
  destination: { kind: DestinationKind; conversationId: string; label: string };
  /** '' = the agent's own model. */
  modelId: string;
  maxMinutes: number;
  skipIfUnchanged: boolean;
}

/** Settings kept next to each automation in the feature store. */
export type AutomationExtras = Pick<
  AutomationDraft,
  'modelId' | 'maxMinutes' | 'skipIfUnchanged'
> & {
  timezone: string;
  filter: string;
  conversationId: string;
};

export function defaultExtras(automation: Automation): AutomationExtras {
  const label = automation.destination.label;
  return {
    timezone: DEFAULT_TIMEZONE,
    filter: '',
    conversationId: label.startsWith('#') ? label.slice(1) : `dm-${label.toLowerCase()}`,
    modelId: '',
    maxMinutes: 10,
    skipIfUnchanged: automation.trigger.kind === 'schedule',
  };
}

export function draftFromAutomation(
  automation: Automation,
  extras: AutomationExtras,
): AutomationDraft {
  const { trigger } = automation;
  return {
    name: automation.name,
    description: automation.description,
    agentId: automation.agentId ?? '',
    prompt: normalizeSkillTokens(automation.prompt),
    triggerKind: trigger.kind,
    schedule:
      trigger.kind === 'schedule'
        ? parseCron(trigger.cron, extras.timezone)
        : parseCron('0 9 * * 1-5', extras.timezone),
    event:
      trigger.kind === 'event'
        ? { integration: trigger.integrationId, event: trigger.event, filter: extras.filter }
        : { integration: 'github', event: 'issues.opened', filter: extras.filter },
    destination: {
      kind: automation.destination.kind,
      conversationId: extras.conversationId,
      label: automation.destination.label,
    },
    modelId: extras.modelId,
    maxMinutes: extras.maxMinutes,
    skipIfUnchanged: extras.skipIfUnchanged,
  };
}

/** Writes a draft back. `triggerLabel` is the plain-English chip stored on the trigger. */
export function applyDraft(
  automation: Automation,
  draft: AutomationDraft,
  triggerLabel: string,
): { automation: Automation; extras: AutomationExtras } {
  let trigger: RoutineTrigger;
  if (draft.triggerKind === 'schedule') {
    trigger = { kind: 'schedule', cron: toCron(draft.schedule), label: triggerLabel };
  } else if (draft.triggerKind === 'event') {
    trigger = {
      kind: 'event',
      integrationId: draft.event.integration,
      event: draft.event.event,
      label: triggerLabel,
    };
  } else {
    trigger = { kind: 'webhook', label: triggerLabel };
  }
  return {
    automation: {
      ...automation,
      name: draft.name.trim() || automation.name,
      description: draft.description,
      agentId: draft.agentId,
      prompt: draft.prompt,
      trigger,
      destination: { kind: draft.destination.kind, label: draft.destination.label },
    },
    extras: {
      timezone: draft.schedule.timezone,
      filter: draft.event.filter,
      conversationId: draft.destination.conversationId,
      modelId: draft.modelId,
      maxMinutes: draft.maxMinutes,
      skipIfUnchanged: draft.skipIfUnchanged,
    },
  };
}

export function sameDraft(a: AutomationDraft, b: AutomationDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Deterministic webhook URL and secret for an automation id. */
export function webhookFor(id: string): { url: string; secret: string } {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  const token = hash.toString(36).padStart(7, '0');
  return {
    url: `https://hooks.koda.dev/a/${id}-${token}`,
    secret: `whsec_${(hash * 7919).toString(36)}${token}${id.length.toString(36)}k9`,
  };
}

/** Values that keep `{{…}}` prompt variables literal when a prompt comes from the locale. */
export const literalVariables = {
  date: '{{date}}',
  time: '{{time}}',
  last_run: '{{last_run}}',
  payload: '{{event}}',
  event: { title: '{{event.title}}', url: '{{event.url}}', author: '{{event.author}}' },
};
