import type { Artifact, ArtifactContent, ArtifactDocBlock, ArtifactSheet } from '@/domain';

/* Preview content for agent artifacts. Specific artifacts get tailored content; everything else
 * gets believable content for its type, seeded by its title. */

const capacity: ArtifactSheet[] = [
  {
    name: 'This week',
    formats: { 2: 'integer', 3: 'integer', 4: 'percent' },
    rows: [
      ['Agent', 'Focus', 'Tasks', 'Hours', 'Load'],
      ['Nova', 'Launch coordination', 6, 18, 0.72],
      ['Rune', 'Pricing config, Safari fix', 4, 31, 0.94],
      ['Echo', 'VAT research', 3, 12, 0.48],
      ['Juno', 'Reviews', 9, 22, 0.88],
      ['Pixel', 'Promo banner', 2, 14, 0.56],
      ['Sage', 'Changelog', 1, 4, 0.16],
      ['Bolt', 'CI watch', 5, 20, 0.8],
      ['Total', null, 30, 121, null],
    ],
  },
  {
    name: 'Next week',
    formats: { 2: 'integer', 3: 'integer' },
    rows: [
      ['Agent', 'Focus', 'Tasks', 'Hours'],
      ['Nova', 'Retro and follow-ups', 3, 10],
      ['Rune', 'Checkout cleanup', 5, 28],
      ['Juno', 'Reviews', 7, 18],
    ],
  },
];

const budget: ArtifactSheet[] = [
  {
    name: 'Budget',
    formats: { 1: 'currency', 2: 'currency', 3: 'percent' },
    rows: [
      ['Channel', 'Planned', 'Spent', 'Used'],
      ['Paid social', 12000, 9340, 0.778],
      ['Search', 8000, 8120, 1.015],
      ['Newsletter', 1500, 420, 0.28],
      ['Influencers', 6000, 3900, 0.65],
      ['Events', 4000, 0, 0],
      ['Content', 2500, 1980, 0.792],
      ['Total', 34000, 23760, 0.699],
    ],
  },
];

const genericSheet = (title: string): ArtifactSheet[] => [
  {
    name: 'Sheet1',
    formats: { 1: 'integer', 2: 'integer', 3: 'percent' },
    rows: [
      ['Item', 'Before', 'After', 'Change'],
      ...['checkout', 'cart', 'pricing', 'promo', 'account', 'vendor', 'polyfills', 'icons'].map(
        (name, i) => {
          const before = 40 + ((title.length * (i + 3)) % 90);
          const after = Math.round(before * (0.7 + ((i * 7) % 5) / 10));
          return [name, before, after, (after - before) / before];
        },
      ),
    ],
  },
];

const launchPlan: ArtifactDocBlock[][] = [
  [
    { kind: 'h1', text: 'Launch plan' },
    {
      kind: 'p',
      text: 'The public launch is Friday at 10:00 BRT. This plan lists owners, the timeline and how we roll back if checkout errors rise above 1%.',
    },
    { kind: 'h2', text: 'Owners' },
    {
      kind: 'table',
      rows: [
        ['Workstream', 'Owner', 'Reviewer'],
        ['Promo banner', 'Rune', 'Juno'],
        ['Pricing copy', 'Pixel', 'Maya'],
        ['VAT wording', 'Echo', 'Juno'],
        ['Release notes', 'Sage', 'Nova'],
      ],
    },
    { kind: 'h2', text: 'Timeline' },
    {
      kind: 'list',
      ordered: true,
      items: [
        'Thursday 18:00 — merge freeze',
        'Friday 09:30 — go/no-go',
        'Friday 10:00 — flag on for 10%',
        'Friday 14:00 — 100% if error rate is flat',
      ],
    },
  ],
  [
    { kind: 'h2', text: 'Rollback' },
    {
      kind: 'p',
      text: 'Turning the flag off restores the old pricing page within a minute. No migration runs, so rollback has no data cost.',
    },
    {
      kind: 'list',
      items: [
        'Bolt watches checkout errors and pages Nova above 1%.',
        'Juno confirms the rollback in #launch.',
        'Sage updates the status page.',
      ],
    },
    { kind: 'h2', text: 'Open questions' },
    { kind: 'p', text: 'Can pricing config reload without a deploy? Rune is checking (PR #412).' },
  ],
];

const genericDoc = (title: string, summary: string, pages: number): ArtifactDocBlock[][] =>
  Array.from({ length: pages }, (_, page) => [
    ...(page === 0
      ? [
          { kind: 'h1' as const, text: title },
          { kind: 'p' as const, text: summary },
        ]
      : []),
    { kind: 'h2', text: ['Context', 'Findings', 'Details', 'Next steps'][page % 4]! },
    {
      kind: 'p',
      text: 'Each market states prices differently. The pricing page must show the final price with VAT included and name the rate where the law requires it, without changing the layout for other regions.',
    },
    {
      kind: 'list',
      items: [
        'Germany and France: price includes VAT, rate shown on checkout.',
        'Netherlands: "incl. btw" next to every price.',
        'Ireland: no extra wording, receipt lists VAT.',
      ],
    },
    {
      kind: 'table',
      rows: [
        ['Market', 'Rate', 'Label'],
        ['DE', '19%', 'inkl. MwSt.'],
        ['FR', '20%', 'TTC'],
        ['NL', '21%', 'incl. btw'],
      ],
    },
    {
      kind: 'p',
      text: 'Sources are linked in the appendix. Echo checked each rule against the official tax authority page on the date of this report.',
    },
  ]);

const slides = (title: string) => [
  { title, bullets: ['Go/no-go Thursday', 'Owners confirmed', 'Rollback in one minute'] },
  { title: 'Where we are', bullets: ['Banner done', 'VAT wording in review', 'Copy signed off'] },
  { title: 'Risks', bullets: ['Pricing reload needs a deploy', 'Safari tap fix not on main yet'] },
  { title: 'Timeline', bullets: ['Freeze 18:00', 'Flag 10% at 10:00', '100% at 14:00'] },
  { title: 'Asks', bullets: ['Approve the EU copy', 'Confirm support coverage Friday'] },
  { title: 'Decision', bullets: ['Go if checkout error rate stays under 1%'] },
];

const code = `import { z } from 'zod';
import plans from '../../config/pricing.json';

/** One plan as it appears in config/pricing.json. */
const Plan = z.object({
  id: z.string(),
  name: z.string(),
  monthly: z.number().positive(),
  currency: z.enum(['USD', 'EUR', 'BRL']),
  // Shown with VAT included in the EU.
  vatIncluded: z.boolean().default(false),
});

export type Plan = z.infer<typeof Plan>;

export const pricing: Plan[] = z.array(Plan).parse(plans);

export function planById(id: string): Plan | undefined {
  return pricing.find((plan) => plan.id === id);
}
`;

const markdown = (title: string, summary: string) => `# ${title}

${summary}

## Summary

- Owners confirmed for every workstream
- Rollback plan reviewed by **Juno**
- Open question: pricing config reload without deploy

## Checks

1. Error rate under 1% for 30 minutes
2. VAT wording approved for DE, FR, NL
3. Support on call until 18:00

> Ask before anything that sends, spends, deletes or publishes.

\`\`\`bash
pnpm test --filter checkout
\`\`\`
`;

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Preview content for an artifact, or `undefined` when it cannot be previewed. */
export function artifactContent(artifact: Artifact): ArtifactContent | undefined {
  const { id, title, summary } = artifact;
  switch (artifact.type) {
    case 'sheet':
      return {
        type: 'sheet',
        sheets: id === 'nova-a2' ? capacity : id === 'nova-a6' ? budget : genericSheet(title),
      };
    case 'document':
      return {
        type: 'document',
        pages: id === 'nova-a1' ? launchPlan : genericDoc(title, summary, 2),
      };
    case 'pdf':
      return { type: 'pdf', pages: genericDoc(title, summary, id === 'nova-a4' ? 4 : 6) };
    case 'markdown':
      return { type: 'markdown', markdown: markdown(title, summary) };
    case 'image':
      return artifact.transparent
        ? { type: 'image', width: 1024, height: 1024, transparent: true, hue: 320 }
        : { type: 'image', width: 1200, height: 300, transparent: false, hue: 28 };
    case 'slides':
      return { type: 'slides', slides: slides(title) };
    case 'code':
      return { type: 'code', language: artifact.extension, code };
    case 'page':
      return {
        type: 'page',
        url: 'https://preview.acme.dev/onboarding',
        title,
        blocks: [
          { kind: 'h1', text: 'Welcome to Acme' },
          { kind: 'p', text: 'Three short steps and your workspace is ready.' },
          {
            kind: 'list',
            ordered: true,
            items: ['Name your workspace', 'Invite your team', 'Connect your first app'],
          },
        ],
      };
    case 'chart':
      return id === 'bolt-a2'
        ? {
            type: 'chart',
            labels: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'],
            series: [
              { name: 'e2e', values: [14, 11, 16, 9, 7, 5] },
              { name: 'unit', values: [3, 4, 2, 2, 1, 1] },
              { name: 'visual', values: [5, 6, 4, 6, 3, 2] },
            ],
          }
        : {
            type: 'chart',
            labels: days,
            series: [
              { name: 'Nova', values: [320, 410, 380, 520, 460, 120, 90] },
              { name: 'Rune', values: [520, 610, 700, 640, 580, 80, 40] },
              { name: 'Juno', values: [210, 260, 240, 300, 330, 60, 20] },
            ],
          };
    default:
      return undefined;
  }
}
