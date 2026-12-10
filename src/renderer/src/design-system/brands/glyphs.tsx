import type { ReactNode } from 'react';
import type { ProviderBrand } from '@/domain';
import type { IntegrationBrand } from './labels';

/*
 * Original, deliberately generic glyphs on a 16px grid (stroke 1.5, round joins, currentColor).
 * They hint at what each service does; they are not the vendors' logos.
 */

const rays = (count: number, inner: number, long: number, short: number) =>
  Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? short : long;
    const f = (n: number) => Math.round(n * 100) / 100;
    return `M${f(8 + Math.cos(a) * inner)} ${f(8 + Math.sin(a) * inner)}L${f(8 + Math.cos(a) * r)} ${f(8 + Math.sin(a) * r)}`;
  }).join('');

export const providerGlyphs: Record<ProviderBrand, ReactNode> = {
  // A spark: eight rays of alternating length.
  anthropic: <path d={rays(8, 1.6, 6.6, 4.4)} />,
  // A hexagonal knot: hexagon with an inner tri-fold.
  openai: (
    <>
      <path d="M8 1.8l5.4 3.1v6.2L8 14.2l-5.4-3.1V4.9z" />
      <path d="M8 8V4.6M8 8l2.9 1.7M8 8L5.1 9.7" />
    </>
  ),
  // A four-point sparkle.
  google: (
    <path
      d="M8 1.5C8.5 5.4 10.6 7.5 14.5 8 10.6 8.5 8.5 10.6 8 14.5 7.5 10.6 5.4 8.5 1.5 8 5.4 7.5 7.5 5.4 8 1.5z"
      fill="currentColor"
      stroke="none"
    />
  ),
  // A slashed cross: one long stroke, a short counter-stroke and a point.
  xai: (
    <>
      <path d="M4 13L12.5 2.5M3.5 3.5l3.2 3.6" />
      <circle cx="11.6" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  // A route that forks into two destinations.
  openrouter: (
    <>
      <path d="M2 8h3.2c2.3 0 2.3-4 4.6-4H13M5.2 8c2.3 0 2.3 4 4.6 4H13" />
      <path d="M11.5 2.5L13 4l-1.5 1.5M11.5 10.5L13 12l-1.5 1.5" />
    </>
  ),
  // A friendly round head with two ears: local, on-device models.
  ollama: (
    <>
      <path d="M4.5 6.5V3.2c0-.9 1.3-.9 1.5 0l.4 1.8M11.5 6.5V3.2c0-.9-1.3-.9-1.5 0l-.4 1.8" />
      <rect x="3.5" y="5.5" width="9" height="8.5" rx="4" />
      <path d="M6.5 9.2v.3M9.5 9.2v.3" />
    </>
  ),
  // A gust of wind: strokes that curl at their ends.
  mistral: <path d="M2 6h8.2a2 2 0 1 0-2-2M2 9.5h10.2a2 2 0 1 1-2 2M2 13h4.5" />,
  // A lens over a wave: searching the depths.
  deepseek: (
    <>
      <circle cx="7" cy="7" r="4.75" />
      <path d="M4.6 7.6c.8-.8 1.6-.8 2.4 0s1.6.8 2.4 0M10.5 10.5l3 3" />
    </>
  ),
  // A plug: any endpoint you wire in yourself. Deliberately brand-neutral.
  custom: (
    <>
      <path d="M6 2v3M10 2v3" />
      <path d="M4 5h8v2.5a4 4 0 0 1-8 0V5z" />
      <path d="M8 11.5V14" />
    </>
  ),
};

export const brandGlyphs: Record<IntegrationBrand, ReactNode> = {
  // A branch leaving a trunk.
  github: (
    <>
      <circle cx="4.5" cy="3.5" r="1.5" />
      <circle cx="4.5" cy="12.5" r="1.5" />
      <circle cx="11.5" cy="5" r="1.5" />
      <path d="M4.5 5v6M11.5 6.5c0 2.5-2 3.4-7 4" />
    </>
  ),
  // Two branches merging into one.
  gitlab: (
    <>
      <circle cx="3.5" cy="3.5" r="1.5" />
      <circle cx="12.5" cy="3.5" r="1.5" />
      <circle cx="8" cy="12.5" r="1.5" />
      <path d="M3.5 5c0 3 4.5 3 4.5 6M12.5 5c0 3-4.5 3-4.5 6" />
    </>
  ),
  // Stacked bars of decreasing length: an issue queue.
  linear: <path d="M2.5 4h11M2.5 8h8M2.5 12h5" />,
  // A ticket with notches.
  jira: (
    <>
      <path d="M2 4.5A1 1 0 0 1 3 3.5h10a1 1 0 0 1 1 1V6.5a1.5 1.5 0 0 0 0 3v2a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-2a1.5 1.5 0 0 0 0-3z" />
      <path d="M10 5.5v1M10 9.5v1" />
    </>
  ),
  // A chat bubble with a hash.
  slack: (
    <>
      <path d="M3.5 2.5h9a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H7l-3 2.5v-2.5h-.5A1.5 1.5 0 0 1 2 10V4a1.5 1.5 0 0 1 1.5-1.5z" />
      <path d="M6.5 4.8l-.6 4.4M9.6 4.8L9 9.2M5 6h5.8M4.7 8h5.8" />
    </>
  ),
  // A rounded gamepad.
  discord: (
    <>
      <path d="M4.6 3.5h6.8c1.3 0 2.2.8 2.5 2l.9 4.6c.3 1.6-1.7 2.6-2.8 1.4l-1-1.1H5l-1 1.1c-1.1 1.2-3.1.2-2.8-1.4l.9-4.6c.3-1.2 1.2-2 2.5-2z" />
      <path d="M5.5 6.2v1.6M4.7 7h1.6M10.5 6.6v.2M11.5 7.6v.2" />
    </>
  ),
  // An envelope.
  gmail: (
    <>
      <rect x="2" y="3.5" width="12" height="9" rx="1.5" />
      <path d="M2.5 4.5L8 8.5l5.5-4" />
    </>
  ),
  // A calendar page with a marked day.
  'google-calendar': (
    <>
      <rect x="2.5" y="3" width="11" height="10.5" rx="1.5" />
      <path d="M2.5 6.5h11M5.5 1.8v2.4M10.5 1.8v2.4" />
      <rect x="9" y="9" width="2" height="2" rx="0.5" fill="currentColor" stroke="none" />
    </>
  ),
  // A folder with a cloud-sync dot.
  'google-drive': (
    <>
      <path d="M2 5a1.5 1.5 0 0 1 1.5-1.5h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6.5v5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
      <path d="M6.5 10.5h3" />
    </>
  ),
  // A page with a folded corner and two blocks.
  notion: (
    <>
      <path d="M3.5 2.5h6l3 3v8h-9z" />
      <path d="M9.5 2.5v3h3M5.8 8h4.4M5.8 10.5h2.8" />
    </>
  ),
  // A pen tool: a curve with anchor points.
  figma: (
    <>
      <path d="M3 12.5C4 6.5 9 3.5 13 3.5" />
      <rect x="1.8" y="11.3" width="2.4" height="2.4" rx="0.5" />
      <rect x="11.8" y="2.3" width="2.4" height="2.4" rx="0.5" />
      <path d="M8 9l2.2 2.2-1.3 2.3-2.2-2.2z" />
    </>
  ),
  // A pulse inside a ring: watching for errors.
  sentry: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M4 8.5h1.6l1.2-2.5 2 4.5 1.2-2h2" />
    </>
  ),
  // Stacked chevrons: ship it.
  vercel: <path d="M4 9.5l4-4 4 4M4 13l4-4 4 4M4 3h8" />,
  // A database cylinder.
  postgres: (
    <>
      <ellipse cx="8" cy="4" rx="5" ry="2" />
      <path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" />
    </>
  ),
  // A payment card.
  stripe: (
    <>
      <rect x="1.8" y="3.5" width="12.4" height="9" rx="1.5" />
      <path d="M1.8 6.5h12.4M4.5 10h2.5" />
    </>
  ),
  // A paper plane.
  telegram: (
    <>
      <path d="M14 2.5L1.8 7.4l4.4 1.4L14 2.5l-2.4 11-5.4-4.7" />
      <path d="M6.2 8.8v4l2-2.3" />
    </>
  ),
  // A plug: a protocol connector.
  mcp: (
    <>
      <path d="M5.5 2v3M10.5 2v3M3.5 5h9v2.5a4.5 4.5 0 0 1-9 0z" />
      <path d="M8 12v2.5" />
    </>
  ),
  // Three linked nodes.
  webhook: (
    <>
      <circle cx="8" cy="4" r="2" />
      <circle cx="3.8" cy="11.5" r="2" />
      <circle cx="12.2" cy="11.5" r="2" />
      <path d="M7 5.8l-2.2 3.9M9 5.8l2.2 3.9M5.8 11.5h4.4" />
    </>
  ),
};
