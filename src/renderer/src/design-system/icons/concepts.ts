import {
  Blocks,
  BookOpen,
  Bot,
  Brain,
  CalendarClock,
  ChartColumn,
  CircleDot,
  CirclePlay,
  CodeXml,
  Cpu,
  FileDiff,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  GraduationCap,
  Hash,
  House,
  Inbox,
  Lightbulb,
  ListChecks,
  MessageSquare,
  Package,
  Repeat,
  ServerCog,
  Settings,
  Sparkles,
  SquareTerminal,
  Wallet,
  Workflow,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';

/**
 * One lucide icon per product concept. Use these wherever the concept itself is shown (nav,
 * tabs, search results, section headers, empty states) so the same idea always looks the same.
 * Actions on a concept (add, edit, delete) keep their own action icons.
 */
export const conceptIcons = {
  /** The start screen: the day's summary. */
  home: House,
  agent: Bot,
  chat: MessageSquare,
  channel: Hash,
  task: ListChecks,
  automation: Workflow,
  /** Schedule trigger (cron, every weekday…). */
  schedule: CalendarClock,
  /** Event trigger (something happened in an integration). */
  event: Zap,
  routine: Repeat,
  integration: Blocks,
  mcpServer: ServerCog,
  /** Providers and models: the "brain" an agent runs on. Use ProviderIcon/ModelIcon for a specific one. */
  provider: Cpu,
  model: Cpu,
  /** Model reasoning / thinking / effort. */
  reasoning: Lightbulb,
  memory: Brain,
  knowledge: BookOpen,
  skill: GraduationCap,
  /** A tool call or a tool an agent may use. */
  tool: Wrench,
  artifact: Package,
  inbox: Inbox,
  report: ChartColumn,
  spend: Wallet,
  project: FolderGit2,
  code: CodeXml,
  changes: FileDiff,
  pullRequest: GitPullRequest,
  issue: CircleDot,
  pipeline: CirclePlay,
  terminal: SquareTerminal,
  branch: GitBranch,
  settings: Settings,
  /** "Let the AI do it": generate, explain, suggest a fix. Never a noun. */
  aiAssist: Sparkles,
} satisfies Record<string, LucideIcon>;

export type Concept = keyof typeof conceptIcons;
