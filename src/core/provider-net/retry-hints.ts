/**
 * Server retry hints (L04 §5.10; header names `m2-verify` item 5, see `docs/testing/verify-log.md`):
 * `retry-after-ms` (OpenAI), `retry-after` in seconds or as an HTTP date (RFC 9110),
 * `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-reset` (RFC 3339 instants) and
 * `x-ratelimit-reset-{requests,tokens}` (OpenAI durations such as `1s`, `6m0s`, `20ms`).
 * The first present hint, in that order, wins; a malformed value is ignored. Bounded to 1 day.
 */

const DAY_MS = 86_400_000;

function bounded(ms: number): number | undefined {
  return Number.isFinite(ms) && ms >= 0 ? Math.min(Math.ceil(ms), DAY_MS) : undefined;
}

/** OpenAI durations: `1h2m3.5s`, `20ms`, `6m0s`. */
export function parseDuration(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^(\d+(\.\d+)?(ms|h|m|s))+$/.test(trimmed)) return undefined;
  let total = 0;
  for (const [, value, unit] of trimmed.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) {
    const n = Number(value);
    total +=
      unit === 'h' ? n * 3_600_000 : unit === 'm' ? n * 60_000 : unit === 's' ? n * 1_000 : n;
  }
  return total;
}

function parseInstant(text: string, now: number): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(text.trim())) return undefined;
  const at = Date.parse(text);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

function parseRetryAfter(text: string, now: number): number | undefined {
  const trimmed = text.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed) * 1_000;
  // HTTP date (IMF-fixdate and the obsolete forms Date.parse accepts).
  if (!/[a-z]/i.test(trimmed)) return undefined;
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

const ANTHROPIC_RESETS = [
  'anthropic-ratelimit-requests-reset',
  'anthropic-ratelimit-tokens-reset',
  'anthropic-ratelimit-input-tokens-reset',
  'anthropic-ratelimit-output-tokens-reset',
];

/** The delay in ms the server asked for, or `undefined`. `now` comes from the clock. */
export function parseRetryHint(headers: Headers, now: number): number | undefined {
  const ms = headers.get('retry-after-ms');
  if (ms !== null && /^\d+(\.\d+)?$/.test(ms.trim())) return bounded(Number(ms));
  const after = headers.get('retry-after');
  if (after !== null) {
    const parsed = parseRetryAfter(after, now);
    if (parsed !== undefined) return bounded(parsed);
  }
  const anthropic = ANTHROPIC_RESETS.map((name) => headers.get(name))
    .filter((v): v is string => v !== null)
    .map((v) => parseInstant(v, now))
    .filter((v): v is number => v !== undefined);
  if (anthropic.length > 0) return bounded(Math.max(...anthropic));
  const openai = ['x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens']
    .map((name) => headers.get(name))
    .filter((v): v is string => v !== null)
    .map(parseDuration)
    .filter((v): v is number => v !== undefined);
  if (openai.length > 0) return bounded(Math.max(...openai));
  return undefined;
}
