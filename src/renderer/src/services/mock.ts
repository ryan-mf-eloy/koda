import { currentDataLayer } from './data/runtime';
import { artifactContent } from '@/mocks/artifact-content';
import { messagesByConversation } from '@/mocks/chat';
import {
  issues,
  pipelines,
  pullRequests,
  sourceControlByWorktree,
  terminalsByWorktree,
} from '@/mocks/code';
import { gitProfiles } from '@/mocks/git-profiles';
import { integrations, mcpServers } from '@/mocks/integrations';
import { buildUsageReport } from '@/mocks/reports';
import { skills } from '@/mocks/skills';
import { automations } from '@/mocks/automations';
import { inboxItems } from '@/mocks/inbox';
import { tasks } from '@/mocks/tasks';
import { taskWorkflow } from '@/mocks/workflow';
import { hosts, repos, statusSnapshot } from '@/mocks/workspace';
import type { KodaServices } from './types';

const ok = <T>(value: T): Promise<T> => Promise.resolve(value);

function listTasks() {
  const transport = currentDataLayer()?.transport;
  if (transport && transport.kind !== 'mock') return ok([]);
  return transport?.readMockTasks?.() ?? ok(structuredClone(tasks));
}

/** In-memory implementation backed by src/mocks. No latency, no persistence. */
export const mockServices: KodaServices = {
  session: {
    status: () => ok(statusSnapshot),
  },
  agents: {
    artifactContent: (artifact) => ok(artifactContent(artifact)),
  },
  skills: {
    list: () => ok(skills),
  },
  chat: {
    messages: (conversationId) => ok(messagesByConversation[conversationId] ?? []),
  },
  tasks: {
    list: listTasks,
    get: async (id) => (await listTasks()).find((task) => task.id === id),
    workflow: () => ok(taskWorkflow),
  },
  automations: {
    list: () => ok(automations),
    get: (id) => ok(automations.find((automation) => automation.id === id)),
  },
  inbox: {
    list: () => ok(inboxItems),
  },
  integrations: {
    list: () => ok(integrations),
    mcpServers: () => ok(mcpServers),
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
