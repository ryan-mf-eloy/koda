import type { Agent, ContextCategory, ContextCategoryId, ContextUsage } from '@/domain';
import { agents } from './agents';
import { integrations } from './integrations';
import { models } from './providers';
import { conversations } from './workspace';

/** Nova's dm: a long but comfortable thread on a 1M window. */
const novaDm: ContextUsage = {
  limitTokens: 1_000_000,
  autoCompactAt: 'auto',
  bufferTokens: 45_000,
  categories: [
    { id: 'messages', tokens: 318_400 },
    {
      id: 'integrations',
      tokens: 74_300,
      count: 6,
      items: [
        { name: 'GitHub', tokens: 21_600, brand: 'github' },
        { name: 'Linear', tokens: 16_900, brand: 'linear' },
        { name: 'Slack', tokens: 14_200, brand: 'slack' },
        { name: 'Google Calendar', tokens: 9_800, brand: 'google-calendar' },
        { name: 'Notion', tokens: 7_300, brand: 'notion' },
        { name: 'Docs search', tokens: 4_500, brand: 'mcp-docs-search' },
      ],
    },
    {
      id: 'files',
      tokens: 61_800,
      count: 9,
      items: [
        { name: 'launch-plan.md', tokens: 18_400 },
        { name: 'q4-roadmap.pdf', tokens: 16_200 },
        { name: 'pricing-eu.xlsx', tokens: 11_900 },
      ],
    },
    { id: 'knowledge', tokens: 41_200, count: 14 },
    { id: 'tools', tokens: 38_600, count: 24 },
    {
      id: 'instructions',
      tokens: 12_900,
      count: 3,
      items: [
        { name: 'Slack', tokens: 5_100, brand: 'slack' },
        { name: 'Linear', tokens: 4_400, brand: 'linear' },
        { name: 'Notion', tokens: 3_400, brand: 'notion' },
      ],
    },
    { id: 'system', tokens: 12_500 },
    {
      id: 'skills',
      tokens: 9_400,
      count: 5,
      items: [
        { name: 'plan-and-delegate', tokens: 3_800 },
        { name: 'status-update', tokens: 2_600 },
        { name: 'triage-inbox', tokens: 1_900 },
      ],
    },
    { id: 'memory', tokens: 6_800, count: 31 },
    {
      id: 'subagents',
      tokens: 4_100,
      count: 4,
      items: [
        { name: 'Rune', tokens: 1_200 },
        { name: 'Juno', tokens: 1_100 },
        { name: 'Echo', tokens: 900 },
        { name: 'Pixel', tokens: 900 },
      ],
    },
  ],
  deferred: [
    { id: 'integrations', tokens: 186_400, count: 212 },
    { id: 'tools', tokens: 17_200, count: 9 },
  ],
};

/** Nova's coordinator session: close to the auto-compact point it was set to. */
const euPromoSession: ContextUsage = {
  limitTokens: 1_000_000,
  autoCompactAt: 0.9,
  bufferTokens: 45_000,
  categories: [
    { id: 'messages', tokens: 512_300 },
    {
      id: 'files',
      tokens: 168_400,
      count: 23,
      items: [
        { name: 'src/checkout/promo.ts', tokens: 31_200 },
        { name: 'src/tax/rules.ts', tokens: 27_900 },
        { name: 'src/checkout/total.ts', tokens: 22_400 },
        { name: 'test/promo.test.ts', tokens: 18_600 },
        { name: 'docs/tax-eu.md', tokens: 12_300 },
      ],
    },
    {
      id: 'integrations',
      tokens: 61_200,
      count: 5,
      items: [
        { name: 'GitHub', tokens: 21_600, brand: 'github' },
        { name: 'Playwright', tokens: 14_800, brand: 'mcp-playwright' },
        { name: 'Sentry', tokens: 11_300, brand: 'sentry' },
        { name: 'Filesystem', tokens: 8_200, brand: 'mcp-filesystem' },
        { name: 'Vercel', tokens: 5_300, brand: 'vercel' },
      ],
    },
    { id: 'tools', tokens: 38_600, count: 24 },
    {
      id: 'subagents',
      tokens: 27_300,
      count: 3,
      items: [
        { name: 'promo-fix worker', tokens: 11_800 },
        { name: 'tax-rules worker', tokens: 9_600 },
        { name: 'tests worker', tokens: 5_900 },
      ],
    },
    { id: 'knowledge', tokens: 22_700, count: 6 },
    { id: 'system', tokens: 12_500 },
    {
      id: 'instructions',
      tokens: 10_800,
      count: 2,
      items: [
        { name: 'Playwright', tokens: 6_300, brand: 'mcp-playwright' },
        { name: 'GitHub', tokens: 4_500, brand: 'github' },
      ],
    },
    { id: 'skills', tokens: 9_400, count: 5 },
    { id: 'memory', tokens: 6_800, count: 31 },
  ],
  deferred: [{ id: 'integrations', tokens: 94_700, count: 118 }],
};

/** Rune's checks session ran with auto-compact off and is nearly full. */
const checksSession: ContextUsage = {
  limitTokens: 1_000_000,
  autoCompactAt: 'off',
  bufferTokens: 45_000,
  categories: [
    { id: 'messages', tokens: 721_900 },
    {
      id: 'files',
      tokens: 121_600,
      count: 17,
      items: [
        { name: 'src/checks/detail-link.tsx', tokens: 24_800 },
        { name: 'src/checks/router.ts', tokens: 19_100 },
        { name: 'ci/logs/run-4412.txt', tokens: 17_300 },
      ],
    },
    {
      id: 'integrations',
      tokens: 44_100,
      count: 4,
      items: [
        { name: 'GitHub', tokens: 21_600, brand: 'github' },
        { name: 'Linear', tokens: 9_900, brand: 'linear' },
        { name: 'Sentry', tokens: 7_300, brand: 'sentry' },
        { name: 'Vercel', tokens: 5_300, brand: 'vercel' },
      ],
    },
    { id: 'tools', tokens: 38_600, count: 24 },
    { id: 'system', tokens: 20_300 },
    { id: 'instructions', tokens: 7_900, count: 2 },
    { id: 'skills', tokens: 6_200, count: 4 },
    { id: 'memory', tokens: 3_400, count: 12 },
  ],
};

const fixtures: Record<string, ContextUsage> = {
  'dm-nova': novaDm,
  's-eu-promo': euPromoSession,
  's-checks': checksSession,
};

/** Share of the used tokens each category takes in a generated snapshot. */
const profile: [ContextCategoryId, number][] = [
  ['messages', 0.56],
  ['integrations', 0.12],
  ['files', 0.08],
  ['tools', 0.07],
  ['knowledge', 0.05],
  ['system', 0.04],
  ['instructions', 0.03],
  ['skills', 0.03],
  ['memory', 0.02],
];

function generated(agent: Agent, limitTokens: number): ContextUsage {
  const used = Math.round(limitTokens * (agent.contextUsage ?? 0));
  const grants = agent.tools.filter((tool) => tool.access !== 'off');
  const categories: ContextCategory[] = profile.map(([id, share]) => {
    const tokens = Math.round((used * share) / 100) * 100;
    if (id === 'integrations' && grants.length > 0) {
      const each = Math.round(tokens / grants.length / 100) * 100;
      return {
        id,
        tokens,
        count: grants.length,
        items: grants.map((grant, index) => ({
          name: integrations.find((i) => i.id === grant.integrationId)?.name ?? grant.integrationId,
          brand: grant.integrationId,
          tokens: Math.max(100, each - index * 400),
        })),
      };
    }
    if (id === 'skills' && agent.skills.length > 0) {
      return {
        id,
        tokens,
        count: agent.skills.length,
        items: agent.skills.slice(0, 5).map((skill, index) => ({
          name: skill.name,
          tokens: Math.max(100, Math.round(tokens / (index + 2) / 100) * 100),
        })),
      };
    }
    return { id, tokens };
  });
  return {
    limitTokens,
    autoCompactAt: 'auto',
    bufferTokens: Math.round(limitTokens * 0.045),
    categories,
  };
}

/** The context window of a conversation's lead agent. */
export function contextUsageFor(conversationId: string): ContextUsage | undefined {
  const fixture = fixtures[conversationId];
  if (fixture) return fixture;
  const conversation = conversations.find((c) => c.id === conversationId);
  if (!conversation) return undefined;
  const agent = agents.find((a) => a.id === (conversation.leadAgentId ?? conversation.agentIds[0]));
  if (!agent) return undefined;
  const model = models.find((m) => m.id === (conversation.modelId ?? agent.modelId));
  return generated(agent, model?.contextWindow ?? 200_000);
}
