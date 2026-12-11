import type {
  Artifact,
  ArtifactContent,
  Automation,
  ContextUsage,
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
  GitProfile,
  Repo,
  ReportRange,
  Skill,
  SlashCommand,
  SourceControlState,
  StatusSnapshot,
  Task,
  TaskWorkflow,
  TerminalSession,
  UsageReport,
} from '@/domain';

/** Lines the activity simulator walks through, per agent and per mood. */
export interface AgentActivityScript {
  /** Working lines per agent id, walked in order and wrapping around. */
  work: Record<ID, string[]>;
  /** Working lines for agents without their own. */
  fallback: string[];
  /** Lines while an agent plans its next step. */
  thinking: string[];
  /** Lines while an agent replies. */
  replying: string[];
}

/**
 * The only door between UI and data.
 *
 * The legacy read methods (L30 §5.3) still served by the fixtures of ./mock.ts. Each one is
 * deleted when its screen moves to the Core; the M1 ones (agents, templates, conversations,
 * profile, shortcuts, sidebar sections, starter team) are gone.
 */
export interface KodaServices {
  session: {
    status(): Promise<StatusSnapshot>;
  };
  agents: {
    /** Preview content for an artifact; `undefined` when it cannot be previewed. */
    artifactContent(artifact: Artifact): Promise<ArtifactContent | undefined>;
    /** Lines agents work through while the app simulates activity (mock phase). */
    activityScript(): Promise<AgentActivityScript>;
  };
  skills: {
    /** The skill library: built-in, global and every agent's own skills. */
    list(): Promise<Skill[]>;
  };
  chat: {
    messages(conversationId: ID): Promise<Message[]>;
    slashCommands(): Promise<SlashCommand[]>;
    /** Context-window breakdown of the conversation's lead agent. */
    contextUsage(conversationId: ID): Promise<ContextUsage | undefined>;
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
    /** The user's Git profiles; one is the default. */
    gitProfiles(): Promise<GitProfile[]>;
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
