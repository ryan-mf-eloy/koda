import type { TFunction } from 'i18next';
import { DEFAULT_TIMEZONE, parseCron } from './schedule';
import { literalVariables, type AutomationDraft } from './draft';

export type TemplateId = 'digest' | 'triage' | 'report' | 'ci' | 'deps' | 'blank';

export const templateIds: TemplateId[] = ['digest', 'triage', 'report', 'ci', 'deps', 'blank'];

/** A starting draft per template; names and prompts come from the locale. */
export function templateDraft(id: TemplateId, t: TFunction): AutomationDraft {
  const text = (key: string) =>
    id === 'blank' ? '' : t(`automations:templates.${id}.${key}`, literalVariables);
  const base: AutomationDraft = {
    name: text('name'),
    description: text('description'),
    agentId: 'nova',
    prompt: text('prompt'),
    triggerKind: 'schedule',
    schedule: parseCron('0 9 * * 1-5', DEFAULT_TIMEZONE),
    event: { integration: 'github', event: 'issues.opened', filter: '' },
    destination: { kind: 'inbox', conversationId: 'dm-nova', label: 'Inbox' },
    modelId: '',
    maxMinutes: 10,
    skipIfUnchanged: true,
  };
  switch (id) {
    case 'digest':
      return {
        ...base,
        destination: { kind: 'conversation', conversationId: 'dm-nova', label: 'Nova' },
      };
    case 'triage':
      return { ...base, agentId: 'juno', triggerKind: 'event', skipIfUnchanged: false };
    case 'report':
      return { ...base, agentId: 'echo', schedule: parseCron('0 8 * * 1', DEFAULT_TIMEZONE) };
    case 'ci':
      return {
        ...base,
        agentId: 'bolt',
        triggerKind: 'event',
        event: { integration: 'github', event: 'workflow_run.failed', filter: 'branch:main' },
        skipIfUnchanged: false,
        destination: { kind: 'conversation', conversationId: 'dm-bolt', label: 'Bolt' },
      };
    case 'deps':
      return { ...base, agentId: 'rune', schedule: parseCron('0 6 * * 3', DEFAULT_TIMEZONE) };
    case 'blank':
      return base;
  }
}
