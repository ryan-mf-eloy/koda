import {
  BarChart3,
  Blocks,
  Bot,
  Code2,
  Cpu,
  Inbox,
  ListChecks,
  MessageSquare,
  Settings,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

const areas: Record<string, { navKey: string; icon: LucideIcon }> = {
  inbox: { navKey: 'inbox', icon: Inbox },
  tasks: { navKey: 'tasks', icon: ListChecks },
  automations: { navKey: 'automations', icon: Workflow },
  agents: { navKey: 'agents', icon: Bot },
  integrations: { navKey: 'integrations', icon: Blocks },
  providers: { navKey: 'providers', icon: Cpu },
  code: { navKey: 'code', icon: Code2 },
  reports: { navKey: 'reports', icon: BarChart3 },
  settings: { navKey: 'settings', icon: Settings },
  chat: { navKey: '', icon: MessageSquare },
};

/**
 * Fallback title (a `common:nav.*` key) and icon for a tab whose page has not described itself yet.
 */
export function tabFallback(path: string): { navKey?: string; icon: LucideIcon } {
  const area = areas[path.split('/')[1] ?? ''];
  return area ? { navKey: area.navKey || undefined, icon: area.icon } : { icon: MessageSquare };
}
