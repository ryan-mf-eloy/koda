import { Server, Webhook, type LucideIcon } from 'lucide-react';
import {
  siClaude,
  siDeepseek,
  siDiscord,
  siFigma,
  siGithub,
  siGitlab,
  siGmail,
  siGoogle,
  siGooglecalendar,
  siGoogledrive,
  siGooglegemini,
  siJira,
  siLinear,
  siMeta,
  siMistralai,
  siModelcontextprotocol,
  siNotion,
  siOllama,
  siOpenrouter,
  siPostgresql,
  siQwen,
  siSentry,
  siStripe,
  siTelegram,
  siVercel,
  siAnthropic,
  type SimpleIcon,
} from 'simple-icons';
import type { ProviderBrand } from '@/domain';
import { lobe } from './art/lobe';
import { fromPath, type LogoArt } from './art/parse';
import { slack, slackColor, slackHex } from './art/slack';
import type { IntegrationBrand, ModelFamily } from './labels';

/**
 * How a brand is drawn. `logo`: the vendor's real mark from a bundled icon package. `interface`:
 * the key is a concept rather than a company (a webhook, a custom endpoint), so a lucide icon.
 * Brands found in neither package have no entry and render a `Monogram`.
 */
export type BrandMark =
  | {
      kind: 'logo';
      mono: LogoArt;
      /** Multicolour artwork, when the package ships one. */
      color?: LogoArt;
      /** The vendor's primary colour, as published by the package. */
      hex?: string;
    }
  | { kind: 'interface'; Icon: LucideIcon };

const hex = (icon: SimpleIcon) => `#${icon.hex}`;

/** A simple-icons (CC0) logo: single path, coloured with the package's hex. */
const simple = (icon: SimpleIcon): BrandMark => ({
  kind: 'logo',
  mono: fromPath(icon.path),
  hex: hex(icon),
});

const logo = (mono: LogoArt, color?: LogoArt, colorHex?: string): BrandMark => ({
  kind: 'logo',
  mono,
  color,
  hex: colorHex,
});

export const providerMarks: Record<ProviderBrand, BrandMark> = {
  anthropic: logo(lobe.anthropic, undefined, hex(siAnthropic)),
  openai: logo(lobe.openai),
  google: logo(lobe.google, lobe.googleColor, hex(siGoogle)),
  xai: logo(lobe.xai),
  openrouter: logo(lobe.openrouter, undefined, hex(siOpenrouter)),
  ollama: logo(lobe.ollama, undefined, hex(siOllama)),
  mistral: logo(lobe.mistral, lobe.mistralColor, hex(siMistralai)),
  deepseek: logo(lobe.deepseek, lobe.deepseekColor, hex(siDeepseek)),
  custom: { kind: 'interface', Icon: Server },
};

export const modelMarks: Record<ModelFamily, BrandMark> = {
  claude: logo(lobe.claude, lobe.claudeColor, hex(siClaude)),
  gpt: logo(lobe.openai),
  grok: logo(lobe.grok),
  gemini: logo(lobe.gemini, lobe.geminiColor, hex(siGooglegemini)),
  gemma: logo(lobe.gemma, lobe.gemmaColor),
  llama: logo(lobe.meta, lobe.metaColor, hex(siMeta)),
  qwen: logo(lobe.qwen, lobe.qwenColor, hex(siQwen)),
  deepseek: logo(lobe.deepseek, lobe.deepseekColor, hex(siDeepseek)),
  mistral: logo(lobe.mistral, lobe.mistralColor, hex(siMistralai)),
};

/** Integrations. Slack is in neither package, so its mark is vendored in `art/slack`. */
export const integrationMarks: Partial<Record<IntegrationBrand, BrandMark>> = {
  github: simple(siGithub),
  gitlab: simple(siGitlab),
  linear: simple(siLinear),
  jira: simple(siJira),
  slack: logo(slack, slackColor, slackHex),
  discord: simple(siDiscord),
  gmail: simple(siGmail),
  'google-calendar': simple(siGooglecalendar),
  'google-drive': simple(siGoogledrive),
  notion: simple(siNotion),
  figma: simple(siFigma),
  sentry: simple(siSentry),
  vercel: simple(siVercel),
  postgres: simple(siPostgresql),
  stripe: simple(siStripe),
  telegram: simple(siTelegram),
  mcp: simple(siModelcontextprotocol),
  webhook: { kind: 'interface', Icon: Webhook },
};

/**
 * Chart colour per provider when its own mark is monochrome but the company publishes a colour
 * for its flagship product (Anthropic → Claude).
 */
export const providerChartHex: Partial<Record<ProviderBrand, string>> = {
  anthropic: hex(siClaude),
};
