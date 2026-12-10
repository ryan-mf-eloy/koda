import type {
  PullStage,
  Task,
  TaskDevelopment,
  TaskWorkflow,
  WorkflowState,
  WorkflowTrigger,
} from '@/domain';
import { ruleTarget } from './workflow';

/** Pull request stages in the order they usually happen. */
export const pullStages: PullStage[] = [
  'draft',
  'open',
  'review-requested',
  'changes-requested',
  'approved',
  'merged',
  'closed',
];

/** Events the drawer can simulate while there is no real Git integration. */
export const simulatedTriggers: WorkflowTrigger[] = [
  'pr-opened',
  'review-requested',
  'changes-requested',
  'pr-approved',
  'pr-merged',
  'checks-failed',
];

/** Triggers that can still happen to a task, by where its implementation stands. */
export function upcomingTriggers(development: TaskDevelopment | undefined): WorkflowTrigger[] {
  const pull = development?.pull;
  if (!pull) {
    return development?.branch
      ? ['pr-opened', 'pr-draft']
      : ['branch-created', 'agent-started', 'pr-opened'];
  }
  switch (pull.stage) {
    case 'draft':
      return ['pr-opened', 'review-requested'];
    case 'open':
    case 'changes-requested':
      return ['review-requested', 'pr-approved', 'pr-merged'];
    case 'review-requested':
      return ['pr-approved', 'pr-merged'];
    case 'approved':
      return ['pr-merged'];
    default:
      return [];
  }
}

/**
 * The next automatic move the workflow will make for this task, e.g. "when the pull request is
 * merged → Staging". `null` when no rule will move it.
 */
export function nextAutomation(
  task: Pick<Task, 'status' | 'stateId' | 'development'>,
  workflow: Pick<TaskWorkflow, 'states' | 'rules'>,
): { trigger: WorkflowTrigger; state: WorkflowState } | null {
  for (const trigger of upcomingTriggers(task.development)) {
    const state = ruleTarget(workflow, trigger, task);
    if (state) return { trigger, state };
  }
  return null;
}

/** A branch name in the usual `<agent>/<key>-<slug>` form, kept under 48 characters. */
export function branchName(task: Pick<Task, 'key' | 'title'>, owner = 'koda'): string {
  const slug = task.title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const name = `${owner}/${task.key.toLowerCase()}-${slug}`;
  if (name.length <= 48) return name;
  return name.slice(0, 48).replace(/-[^-]*$/, '');
}

/** What a simulated Git event does to the task's development data (mock only). */
export function simulateDevelopment(
  task: Pick<Task, 'key' | 'title' | 'development' | 'assigneeAgentId'>,
  trigger: WorkflowTrigger,
): TaskDevelopment {
  const development = task.development ?? {};
  const branch = development.branch ?? {
    repo: 'acme/web',
    name: branchName(task, task.assigneeAgentId),
    commits: 1,
  };
  const number = 420 + ((Number(task.key.split('-')[1]) || 0) % 50);
  const pull = development.pull ?? {
    repo: branch.repo,
    number,
    title: task.title,
    stage: 'open' as PullStage,
    checks: 'running' as const,
    additions: 48,
    deletions: 12,
    href: `/code/${branch.repo.replace('/', '-')}/pulls/${number}`,
  };
  switch (trigger) {
    case 'branch-created':
      return { ...development, branch };
    case 'pr-draft':
      return { ...development, branch, pull: { ...pull, stage: 'draft' } };
    case 'pr-opened':
      return { ...development, branch, pull: { ...pull, stage: 'open' } };
    case 'review-requested':
      return { ...development, branch, pull: { ...pull, stage: 'review-requested' } };
    case 'changes-requested':
      return { ...development, branch, pull: { ...pull, stage: 'changes-requested' } };
    case 'pr-approved':
      return { ...development, branch, pull: { ...pull, stage: 'approved', checks: 'passing' } };
    case 'checks-failed':
      return { ...development, branch, pull: { ...pull, checks: 'failing' } };
    case 'pr-merged':
      return { ...development, branch, pull: { ...pull, stage: 'merged', checks: 'passing' } };
    case 'pr-closed':
      return { ...development, branch, pull: { ...pull, stage: 'closed' } };
    default:
      return development;
  }
}

/** Colour role of each pull request stage (token text classes). */
export const stageTone: Record<PullStage, string> = {
  draft: 'text-fg-muted',
  open: 'text-success',
  'review-requested': 'text-success',
  'changes-requested': 'text-warning',
  approved: 'text-success',
  merged: 'text-ai',
  closed: 'text-danger',
};
