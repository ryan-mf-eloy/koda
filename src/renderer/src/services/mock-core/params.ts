import type { MockSeedName } from './seed';

/** The mock Core's startup parameters (L30 §5.2), read once at boot. */
export interface MockParams {
  live: boolean;
  seed: MockSeedName;
  /** Added before every query and command result, 0–5 000 ms. */
  latencyMs: number;
  /** Procedures that fail `core.unavailable`. */
  failPaths: ReadonlySet<string>;
  /** `?fail=core`: the connection never opens (banner e2e). */
  failCore: boolean;
  /** `?theme=` and `?lang=`, written into the mock's settings. */
  theme?: 'dark' | 'light' | 'system';
  locale?: 'en' | 'pt-BR';
  /** `?vault=`: the vault's state at start (onboarding's vault branch, L26 §4.1). */
  vault?: 'uninitialized' | 'unavailable';
}

export const MOCK_MAX_LATENCY_MS = 5_000;

export function parseMockParams(params: URLSearchParams): MockParams {
  const latency = Number(params.get('latency') ?? '0');
  const fail = (params.get('fail') ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const theme = params.get('theme');
  const lang = params.get('lang');
  const vault = params.get('vault');
  return {
    live: params.get('live') !== 'off',
    seed: params.get('seed') === 'empty' ? 'empty' : 'default',
    latencyMs: Number.isFinite(latency)
      ? Math.min(MOCK_MAX_LATENCY_MS, Math.max(0, Math.round(latency)))
      : 0,
    failPaths: new Set(fail.filter((part) => part !== 'core')),
    failCore: fail.includes('core'),
    ...(theme === 'dark' || theme === 'light' || theme === 'system' ? { theme } : {}),
    ...(lang === 'en' || lang === 'pt-BR' ? { locale: lang } : {}),
    ...(vault === 'uninitialized' || vault === 'unavailable' ? { vault } : {}),
  };
}
