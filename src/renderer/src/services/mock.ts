import { activityScript } from '@/mocks/activity';
import { agents } from '@/mocks/agents';
import { artifactContent } from '@/mocks/artifact-content';
import { messagesByConversation, slashCommands } from '@/mocks/chat';
import { contextUsageFor } from '@/mocks/context';
import {
  issues,
  pipelines,
  pullRequests,
  sourceControlByWorktree,
  terminalsByWorktree,
} from '@/mocks/code';
import { gitProfiles } from '@/mocks/git-profiles';
import { integrations, mcpServers } from '@/mocks/integrations';
import { modelDefaults, models, providers } from '@/mocks/providers';
import { buildUsageReport } from '@/mocks/reports';
import { shortcuts } from '@/mocks/settings';
import { skills } from '@/mocks/skills';
import { currentUser } from '@/mocks/user';
import { automations } from '@/mocks/automations';
import { inboxItems } from '@/mocks/inbox';
import { starterTeam } from '@/mocks/onboarding';
import { tasks } from '@/mocks/tasks';
import { savedTemplates } from '@/mocks/templates';
import { taskWorkflow } from '@/mocks/workflow';
import { conversations, hosts, repos, sidebarSections, statusSnapshot } from '@/mocks/workspace';
import type { KodaServices } from './types';

const ok = <T>(value: T): Promise<T> => Promise.resolve(value);

/** In-memory implementation backed by src/mocks. No latency, no persistence. */
export const mockServices: KodaServices = {
  session: {
    user: () => ok(currentUser),
    status: () => ok(statusSnapshot),
    shortcuts: () => ok(shortcuts),
  },
  agents: {
    list: () => ok(agents),
    get: (id) => ok(agents.find((agent) => agent.id === id)),
    templates: () => ok(savedTemplates),
    artifactContent: (artifact) => ok(artifactContent(artifact)),
    activityScript: () => ok(activityScript),
  },
  skills: {
    list: () => ok(skills),
  },
  chat: {
    conversations: () => ok(conversations),
    conversation: (id) => ok(conversations.find((conversation) => conversation.id === id)),
    messages: (conversationId) => ok(messagesByConversation[conversationId] ?? []),
    slashCommands: () => ok(slashCommands),
    contextUsage: (conversationId) => ok(contextUsageFor(conversationId)),
  },
  sidebar: {
    sections: () => ok(sidebarSections),
  },
  tasks: {
    list: () => ok(tasks),
    get: (id) => ok(tasks.find((task) => task.id === id)),
    workflow: () => ok(taskWorkflow),
  },
  automations: {
    list: () => ok(automations),
    get: (id) => ok(automations.find((automation) => automation.id === id)),
  },
  onboarding: {
    starterTeam: () => ok(starterTeam),
  },
  inbox: {
    list: () => ok(inboxItems),
  },
  integrations: {
    list: () => ok(integrations),
    mcpServers: () => ok(mcpServers),
  },
  providers: {
    list: () => ok(providers),
    models: () => ok(models),
    defaults: () => ok(modelDefaults),
  },
  code: {
    hosts: () => ok(hosts),
    repos: () => ok(repos),
    repo: (id) => ok(repos.find((repo) => repo.id === id)),
    gitProfiles: () => ok(gitProfiles),
    sourceControl: (worktreeId) => ok(sourceControlByWorktree[worktreeId]),
    pullRequests: (repoId) => ok(pullRequests.filter((pr) => pr.repoId === repoId)),
    pullRequest: (repoId, number) =>
      ok(pullRequests.find((pr) => pr.repoId === repoId && pr.number === number)),
    issues: (repoId) => ok(issues.filter((issue) => issue.repoId === repoId)),
    issue: (repoId, number) =>
      ok(issues.find((issue) => issue.repoId === repoId && issue.number === number)),
    pipelines: (repoId) => ok(pipelines.filter((pipeline) => pipeline.repoId === repoId)),
    pipeline: (repoId, id) =>
      ok(pipelines.find((pipeline) => pipeline.repoId === repoId && pipeline.id === id)),
    terminals: (worktreeId) => ok(terminalsByWorktree[worktreeId] ?? []),
  },
  reports: {
    usage: (range) => ok(buildUsageReport(range)),
  },
};
