import type {
  Agent,
  AgentTemplate,
  Artifact,
  ArtifactContent,
  Automation,
  ContextUsage,
  Conversation,
  Host,
  ID,
  InboxItem,
  Integration,
  Issue,
  McpServer,
  Message,
  Model,
  ModelDefaults,
  Pipeline,
  Provider,
  PullRequest,
  Repo,
  ReportRange,
  Shortcut,
  SidebarSection,
  Skill,
  SlashCommand,
  SourceControlState,
  StatusSnapshot,
  Task,
  TaskWorkflow,
  TerminalSession,
  UsageReport,
  User,
} from '@/domain';

/**
 * The only door between UI and data.
 *
 * In this phase every method is served by in-memory mocks (see ./mock.ts).
 * The logic phase swaps the implementation without touching features.
 */
export interface KodaServices {
  session: {
    user(): Promise<User>;
    status(): Promise<StatusSnapshot>;
    shortcuts(): Promise<Shortcut[]>;
  };
  agents: {
    list(): Promise<Agent[]>;
    get(id: ID): Promise<Agent | undefined>;
    templates(): Promise<AgentTemplate[]>;
    /** Preview content for an artifact; `undefined` when it cannot be previewed. */
    artifactContent(artifact: Artifact): Promise<ArtifactContent | undefined>;
  };
  skills: {
    /** The skill library: built-in, global and every agent's own skills. */
    list(): Promise<Skill[]>;
  };
  chat: {
    conversations(): Promise<Conversation[]>;
    conversation(id: ID): Promise<Conversation | undefined>;
    messages(conversationId: ID): Promise<Message[]>;
    slashCommands(): Promise<SlashCommand[]>;
    /** Context-window breakdown of the conversation's lead agent. */
    contextUsage(conversationId: ID): Promise<ContextUsage | undefined>;
  };
  sidebar: {
    sections(): Promise<SidebarSection[]>;
  };
  tasks: {
    list(): Promise<Task[]>;
    get(id: ID): Promise<Task | undefined>;
    /** States, labels and automation rules of the team's workflow. */
    workflow(): Promise<TaskWorkflow>;
  };
  automations: {
    list(): Promise<Automation[]>;
    get(id: ID): Promise<Automation | undefined>;
  };
  inbox: {
    list(): Promise<InboxItem[]>;
  };
  integrations: {
    list(): Promise<Integration[]>;
    mcpServers(): Promise<McpServer[]>;
  };
  providers: {
    list(): Promise<Provider[]>;
    models(): Promise<Model[]>;
    defaults(): Promise<ModelDefaults>;
  };
  code: {
    hosts(): Promise<Host[]>;
    repos(): Promise<Repo[]>;
    repo(id: ID): Promise<Repo | undefined>;
    sourceControl(worktreeId: ID): Promise<SourceControlState | undefined>;
    pullRequests(repoId: ID): Promise<PullRequest[]>;
    pullRequest(repoId: ID, number: number): Promise<PullRequest | undefined>;
    issues(repoId: ID): Promise<Issue[]>;
    issue(repoId: ID, number: number): Promise<Issue | undefined>;
    pipelines(repoId: ID): Promise<Pipeline[]>;
    pipeline(repoId: ID, id: ID): Promise<Pipeline | undefined>;
    terminals(worktreeId: ID): Promise<TerminalSession[]>;
  };
  reports: {
    usage(range: ReportRange): Promise<UsageReport>;
  };
}
