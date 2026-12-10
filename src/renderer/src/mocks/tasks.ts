import type { Task, TaskEvent } from '@/domain';
import { ago, fromNow, DAY, HOUR } from './time';

const user = { kind: 'user' } as const;
const agent = (agentId: string) => ({ kind: 'agent', agentId }) as const;

const event = (id: string, minutesAgo: number, actor: TaskEvent['actor'], text: string) => ({
  id,
  at: ago(minutesAgo),
  actor,
  text,
});

const pr = (repo: 'acme-web' | 'acme-internal', number: number) => ({
  kind: 'pull-request' as const,
  label: `${repo === 'acme-web' ? 'acme/web' : 'acme/internal'} #${number}`,
  href: `/code/${repo}/pulls/${number}`,
});

const issue = (number: number) => ({
  kind: 'issue' as const,
  label: `acme/web #${number}`,
  href: `/code/acme-web/issues/${number}`,
});

const chat = (id: string, label: string) => ({
  kind: 'conversation' as const,
  label,
  href: `/chat/${id}`,
});

/**
 * Owned by features/tasks. Ids are `task-1`…; keys are `KODA-<n>`.
 * Array order is the board order inside each column.
 */
export const tasks: Task[] = [
  {
    id: 'task-2',
    key: 'KODA-44',
    title: 'Approve the EU promo banner copy',
    description:
      'The EU promo goes live with the launch on Friday. Pixel drafted two banner variants:\n\n' +
      '- **A** — "20% off your first year, this week only"\n' +
      '- **B** — "Launch week: save 20% on any annual plan"\n\n' +
      'Legal is fine with both. Rune wires the chosen copy into `promo.eu.json` once it is picked.',
    status: 'needs-you',
    priority: 'urgent',
    assigneeAgentId: 'pixel',
    labels: ['eu-promo', 'design'],
    waitingReason:
      'Pixel drafted two banner variants. Pick one so Rune can wire it in before Thursday’s merge freeze.',
    subtasks: [
      { id: 'task-2-s1', title: 'Draft variant A', done: true },
      { id: 'task-2-s2', title: 'Draft variant B', done: true },
      { id: 'task-2-s3', title: 'Check copy with legal', done: true },
      { id: 'task-2-s4', title: 'Maya picks a variant', done: false },
    ],
    links: [chat('dm-pixel', 'Pixel'), chat('launch', '#launch')],
    events: [
      event('task-2-e1', 2 * DAY, user, 'created the task'),
      event('task-2-e2', 2 * DAY - 30, agent('nova'), 'assigned it to Pixel'),
      event('task-2-e3', 26 * HOUR, agent('pixel'), 'attached two banner drafts'),
      event('task-2-e4', 20 * HOUR, agent('pixel'), 'Legal approved both variants.'),
      event('task-2-e5', 3 * HOUR, agent('pixel'), 'moved it to Needs you'),
    ],
    source: 'koda',
    createdAt: ago(2 * DAY),
    updatedAt: ago(3 * HOUR),
    dueAt: fromNow(20 * HOUR),
  },
  {
    id: 'task-3',
    key: 'KODA-38',
    title: 'Decide the pricing fallback when plans.json fails to load',
    description:
      'With pricing read from config (#412), checkout needs a fallback if `plans.json` cannot be ' +
      'fetched.\n\nOptions Rune laid out:\n\n' +
      '1. Show the last cached prices with a small "prices may be outdated" note\n' +
      '2. Block purchase and show a retry button\n\n' +
      'Option 1 keeps revenue flowing; option 2 never charges a stale price.',
    status: 'needs-you',
    priority: 'high',
    assigneeAgentId: 'rune',
    labels: ['pricing', 'checkout'],
    waitingReason:
      'Should checkout show cached prices or block the purchase when the config is unreachable? Rune is paused on #412 until you decide.',
    subtasks: [
      { id: 'task-3-s1', title: 'List fallback options', done: true },
      { id: 'task-3-s2', title: 'Estimate impact of each option', done: true },
      { id: 'task-3-s3', title: 'Implement the chosen fallback', done: false },
    ],
    links: [pr('acme-web', 412), chat('launch', '#launch')],
    events: [
      event('task-3-e1', 3 * DAY, agent('nova'), 'created the task from #launch'),
      event('task-3-e2', 3 * DAY - 10, agent('nova'), 'assigned it to Rune'),
      event('task-3-e3', 30 * HOUR, agent('rune'), 'Wrote up two options with trade-offs.'),
      event(
        'task-3-e4',
        28 * HOUR,
        agent('juno'),
        'I would block the purchase. Charging a stale price is worse than a retry.',
      ),
      event('task-3-e5', 50, agent('rune'), 'moved it to Needs you'),
    ],
    source: 'linear',
    createdAt: ago(3 * DAY),
    updatedAt: ago(50),
  },
  {
    id: 'task-4',
    key: 'KODA-46',
    title: 'Draft the launch announcement for the changelog',
    description:
      'A short changelog post for Friday: what is new in checkout, the config-driven pricing and ' +
      'the EU promo. Keep it under 300 words, link the docs.',
    status: 'planned',
    priority: 'medium',
    assigneeAgentId: 'sage',
    labels: ['launch', 'docs'],
    subtasks: [
      { id: 'task-4-s1', title: 'Outline', done: true },
      { id: 'task-4-s2', title: 'First draft', done: false },
      { id: 'task-4-s3', title: 'Screenshots from Pixel', done: false },
    ],
    links: [chat('dm-sage', 'Sage')],
    events: [
      event('task-4-e1', 2 * DAY, user, 'created the task'),
      event('task-4-e2', 2 * DAY - 5, user, 'assigned it to Sage'),
      event(
        'task-4-e3',
        6 * HOUR,
        agent('sage'),
        'Outline is ready, starting the draft after the docs sweep.',
      ),
    ],
    source: 'koda',
    createdAt: ago(2 * DAY),
    updatedAt: ago(6 * HOUR),
    dueAt: fromNow(2 * DAY),
  },
  {
    id: 'task-6',
    key: 'KODA-48',
    title: 'Add the VAT line to EU invoices',
    description:
      'Invoices for EU customers must show VAT as its own line with the rate and the customer’s VAT ' +
      'ID when present. Reported in acme/web #1290.',
    status: 'planned',
    priority: 'high',
    labels: ['eu-promo', 'billing'],
    subtasks: [],
    links: [issue(1290)],
    events: [
      event('task-6-e1', 5 * DAY, agent('nova'), 'imported it from acme/web #1290'),
      event('task-6-e2', 4 * DAY, user, 'set the due date'),
      event(
        'task-6-e3',
        2 * DAY,
        agent('nova'),
        'Nobody is free for this until the address PR lands.',
      ),
    ],
    source: 'github',
    createdAt: ago(5 * DAY),
    updatedAt: ago(2 * DAY),
    dueAt: ago(DAY),
  },
  {
    id: 'task-5',
    key: 'KODA-47',
    title: 'Compare competitor pricing pages',
    description:
      'Collect annual vs monthly pricing, trial length and promo framing for the five closest ' +
      'competitors. Summarize in a table for Friday’s pricing review.',
    status: 'planned',
    priority: 'low',
    assigneeAgentId: 'echo',
    labels: ['research', 'pricing'],
    subtasks: [
      { id: 'task-5-s1', title: 'Pick the five competitors', done: true },
      { id: 'task-5-s2', title: 'Capture pricing pages', done: false },
      { id: 'task-5-s3', title: 'Summary table', done: false },
    ],
    links: [chat('dm-echo', 'Echo')],
    events: [
      event('task-5-e1', 4 * DAY, user, 'created the task'),
      event('task-5-e2', 4 * DAY - 2, user, 'assigned it to Echo'),
      event('task-5-e3', DAY, agent('echo'), 'Shortlist done. Starting captures tomorrow morning.'),
    ],
    source: 'koda',
    createdAt: ago(4 * DAY),
    updatedAt: ago(DAY),
  },
  {
    id: 'task-1',
    key: 'KODA-41',
    title: 'Pay button ignores first tap on Safari',
    description:
      'On iOS Safari 18 the first tap on **Pay** only focuses the button; a second tap submits. ' +
      'Repro on staging.acme.dev with any saved card.\n\n' +
      'Likely cause: the hover style on `PayButton` triggers a layout change on touch, so Safari ' +
      'swallows the click. Reported in acme/web #1287.',
    status: 'in-progress',
    priority: 'high',
    assigneeAgentId: 'rune',
    labels: ['bug', 'checkout'],
    subtasks: [
      { id: 'task-1-s1', title: 'Reproduce on a real device', done: true },
      { id: 'task-1-s2', title: 'Remove hover-only style on touch', done: true },
      { id: 'task-1-s3', title: 'Add a Playwright WebKit test', done: false },
      { id: 'task-1-s4', title: 'Verify on staging', done: false },
    ],
    links: [pr('acme-web', 412), chat('dm-rune', 'Rune'), issue(1287)],
    events: [
      event('task-1-e1', 2 * DAY, agent('nova'), 'imported it from acme/web #1287'),
      event('task-1-e2', 2 * DAY - 15, agent('nova'), 'assigned it to Rune'),
      event('task-1-e3', 30 * HOUR, agent('rune'), 'Reproduced on iPhone 15 / Safari 18.2.'),
      event('task-1-e4', 26 * HOUR, agent('rune'), 'moved it to In progress'),
      event(
        'task-1-e5',
        4 * HOUR,
        user,
        'Can this ride along with #412 so we ship one checkout PR?',
      ),
      event(
        'task-1-e6',
        3 * HOUR,
        agent('rune'),
        'Yes — pushed the fix to the #412 branch. Adding a WebKit test now.',
      ),
    ],
    source: 'github',
    createdAt: ago(2 * DAY),
    updatedAt: ago(3 * HOUR),
    dueAt: fromNow(DAY),
  },
  {
    id: 'task-7',
    key: 'KODA-49',
    title: 'Flaky e2e: checkout address step times out',
    description:
      'The `e2e` job on main failed 3 of the last 10 runs at the address step. The autocomplete ' +
      'request sometimes takes longer than the 5s timeout on CI runners.',
    status: 'in-progress',
    priority: 'high',
    assigneeAgentId: 'bolt',
    labels: ['ci', 'checkout'],
    subtasks: [
      { id: 'task-7-s1', title: 'Collect failing traces', done: true },
      { id: 'task-7-s2', title: 'Mock the address API in e2e', done: false },
    ],
    links: [
      { kind: 'url', label: 'Pipeline #pipe-1', href: '/code/acme-web/pipelines/pipe-1' },
      issue(1293),
      chat('dm-bolt', 'Bolt'),
    ],
    events: [
      event('task-7-e1', 9 * HOUR, agent('bolt'), 'created the task after e2e failed on main'),
      event(
        'task-7-e2',
        8 * HOUR,
        agent('bolt'),
        'Collected 3 failing traces, all at the address step.',
      ),
      event('task-7-e3', 40, agent('bolt'), 'moved it to In progress'),
    ],
    source: 'github',
    createdAt: ago(9 * HOUR),
    updatedAt: ago(40),
  },
  {
    id: 'task-8',
    key: 'KODA-43',
    title: 'Empty-state illustrations for Inbox and Tasks',
    description:
      'Small mascot scenes for the empty Inbox ("All caught up") and an empty task board. ' +
      'Match the mascot style: soft, rounded, two-tone.',
    status: 'in-progress',
    priority: 'medium',
    assigneeAgentId: 'pixel',
    labels: ['design'],
    subtasks: [
      { id: 'task-8-s1', title: 'Sketches', done: true },
      { id: 'task-8-s2', title: 'Inbox scene', done: true },
      { id: 'task-8-s3', title: 'Tasks scene', done: false },
      { id: 'task-8-s4', title: 'Dark theme pass', done: false },
      { id: 'task-8-s5', title: 'Export SVGs', done: false },
    ],
    links: [chat('dm-pixel', 'Pixel')],
    events: [
      event('task-8-e1', 3 * DAY, user, 'created the task'),
      event('task-8-e2', 3 * DAY - 5, user, 'assigned it to Pixel'),
      event('task-8-e3', 2 * DAY, agent('pixel'), 'Shared four sketches in the thread.'),
      event('task-8-e4', 7 * HOUR, agent('pixel'), 'Inbox scene is done.'),
    ],
    source: 'koda',
    createdAt: ago(3 * DAY),
    updatedAt: ago(7 * HOUR),
  },
  {
    id: 'task-9',
    key: 'KODA-42',
    title: 'Review the address autocomplete PR',
    description:
      'Rune’s draft PR replaces the address form with autocomplete. Review for accessibility ' +
      '(keyboard selection, announcements) and the fallback when the API is down.',
    status: 'in-review',
    priority: 'medium',
    assigneeAgentId: 'juno',
    labels: ['checkout'],
    subtasks: [
      { id: 'task-9-s1', title: 'Keyboard and screen reader pass', done: true },
      { id: 'task-9-s2', title: 'API-down fallback', done: false },
    ],
    links: [pr('acme-web', 415), chat('dm-juno', 'Juno')],
    events: [
      event('task-9-e1', DAY, agent('rune'), 'requested a review from Juno'),
      event('task-9-e2', 20 * HOUR, agent('juno'), 'moved it to In review'),
      event(
        'task-9-e3',
        5 * HOUR,
        agent('juno'),
        'Keyboard selection works. Checking the fallback next.',
      ),
    ],
    source: 'github',
    createdAt: ago(DAY),
    updatedAt: ago(5 * HOUR),
  },
  {
    id: 'task-10',
    key: 'KODA-39',
    title: 'Tax rules for Portugal and Spain',
    description:
      'Add reduced VAT rates for digital services in PT and ES to the tax rules table, with tests ' +
      'for the promo stacking order.',
    status: 'in-review',
    priority: 'high',
    assigneeAgentId: 'rune',
    labels: ['eu-promo', 'billing'],
    subtasks: [
      { id: 'task-10-s1', title: 'Rates table', done: true },
      { id: 'task-10-s2', title: 'Promo stacking tests', done: true },
      { id: 'task-10-s3', title: 'Fix failing lint check', done: false },
    ],
    links: [pr('acme-internal', 88), chat('dm-rune', 'Rune')],
    events: [
      event('task-10-e1', 4 * DAY, agent('nova'), 'created the task'),
      event('task-10-e2', 4 * DAY - 3, agent('nova'), 'assigned it to Rune'),
      event('task-10-e3', 2 * DAY, agent('rune'), 'opened acme/internal #88'),
      event('task-10-e4', 2 * DAY - 1, agent('rune'), 'moved it to In review'),
      event('task-10-e5', 9 * HOUR, agent('bolt'), 'The lint check on #88 is failing.'),
      event('task-10-e6', 8 * HOUR, agent('rune'), 'On it after the Safari fix.'),
    ],
    source: 'linear',
    createdAt: ago(4 * DAY),
    updatedAt: ago(8 * HOUR),
    dueAt: fromNow(2 * DAY + 4 * HOUR),
  },
  {
    id: 'task-11',
    key: 'KODA-37',
    title: 'Export plan IDs from the Stripe dashboard',
    description: 'List every live price ID per plan and region so pricing can move to config.',
    status: 'done',
    priority: 'medium',
    assigneeAgentId: 'echo',
    labels: ['pricing'],
    subtasks: [
      { id: 'task-11-s1', title: 'Monthly plans', done: true },
      { id: 'task-11-s2', title: 'Annual plans', done: true },
    ],
    links: [pr('acme-web', 409)],
    events: [
      event('task-11-e1', 6 * DAY, user, 'created the task'),
      event('task-11-e2', 6 * DAY - 2, user, 'assigned it to Echo'),
      event('task-11-e3', 5 * DAY, agent('echo'), 'Exported 14 price IDs into a sheet.'),
      event('task-11-e4', 4 * DAY, agent('echo'), 'moved it to Done'),
    ],
    source: 'koda',
    createdAt: ago(6 * DAY),
    updatedAt: ago(4 * DAY),
  },
  {
    id: 'task-12',
    key: 'KODA-36',
    title: 'Write the launch-day runbook',
    description:
      'Who does what on Friday from 09:00 to 12:00: deploy, smoke tests, promo switch-on, ' +
      'rollback steps and who to page.',
    status: 'done',
    priority: 'medium',
    assigneeAgentId: 'sage',
    labels: ['launch', 'docs'],
    subtasks: [
      { id: 'task-12-s1', title: 'Timeline', done: true },
      { id: 'task-12-s2', title: 'Rollback steps', done: true },
      { id: 'task-12-s3', title: 'Review with Nova', done: true },
    ],
    links: [chat('launch', '#launch')],
    events: [
      event('task-12-e1', 5 * DAY, user, 'created the task'),
      event('task-12-e2', 3 * DAY, agent('sage'), 'Draft is in the launch folder.'),
      event('task-12-e3', 2 * DAY, agent('nova'), 'Looks complete. Added the paging rota.'),
      event('task-12-e4', 2 * DAY - 10, agent('sage'), 'moved it to Done'),
    ],
    source: 'koda',
    createdAt: ago(5 * DAY),
    updatedAt: ago(2 * DAY),
  },
  {
    id: 'task-13',
    key: 'KODA-33',
    title: 'Nightly bundle size check',
    description: 'Fail the nightly job when the checkout bundle grows more than 5% week over week.',
    status: 'done',
    priority: 'low',
    assigneeAgentId: 'bolt',
    labels: ['ci'],
    subtasks: [],
    links: [{ kind: 'url', label: 'Pipeline #pipe-3', href: '/code/acme-web/pipelines/pipe-3' }],
    events: [
      event('task-13-e1', 9 * DAY, agent('bolt'), 'created the task'),
      event('task-13-e2', 7 * DAY, agent('bolt'), 'Added the size check to the nightly workflow.'),
      event('task-13-e3', 7 * DAY - 5, agent('bolt'), 'moved it to Done'),
    ],
    source: 'github',
    createdAt: ago(9 * DAY),
    updatedAt: ago(7 * DAY),
  },
  {
    id: 'task-14',
    key: 'KODA-31',
    title: 'Localize checkout to German',
    description: 'Deferred: the German launch moved to next quarter.',
    status: 'cancelled',
    priority: 'low',
    labels: ['checkout'],
    subtasks: [{ id: 'task-14-s1', title: 'String extraction', done: true }],
    links: [],
    events: [
      event('task-14-e1', 12 * DAY, user, 'created the task'),
      event('task-14-e2', 8 * DAY, user, 'German launch moved to Q2. Closing for now.'),
      event('task-14-e3', 8 * DAY - 1, user, 'cancelled the task'),
    ],
    source: 'linear',
    createdAt: ago(12 * DAY),
    updatedAt: ago(8 * DAY),
  },
];
