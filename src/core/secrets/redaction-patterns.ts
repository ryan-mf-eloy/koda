/**
 * Layer 2 of the redactor (L03 §5.6): well-known secret shapes, replaced with
 * `[redacted:<pattern>]` whether or not the vault holds the value.
 */

export interface RedactionPattern {
  name: string;
  regex: RegExp;
  /** Text kept before the secret part (capture group 1), e.g. the header name. */
  keepPrefix?: boolean;
}

export const REDACTION_PATTERNS: readonly RedactionPattern[] = [
  {
    name: 'pem',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  },
  {
    name: 'authorization',
    regex: /(\bauthorization\b["']?\s*[:=]\s*["']?)(?:(?:bearer|basic|token)\s+)?[^\s"',;]+/gi,
    keepPrefix: true,
  },
  {
    name: 'userinfo',
    regex: /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/?#@]+@/gi,
    keepPrefix: true,
  },
  { name: 'github', regex: /\bgithub_pat_[A-Za-z0-9_]{20,}/g },
  { name: 'github', regex: /\bgh[pousr]_[A-Za-z0-9]{20,}/g },
  { name: 'gitlab', regex: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { name: 'slack', regex: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { name: 'aws', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'api-key', regex: /\bsk-[A-Za-z0-9_-]{16,}/g },
  { name: 'jwt', regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
];

export interface PatternSpan {
  start: number;
  end: number;
}

/** Spans of every pattern match (for the streaming hold-back). */
export function patternSpans(text: string): PatternSpan[] {
  const spans: PatternSpan[] = [];
  for (const { regex } of REDACTION_PATTERNS) {
    for (const match of text.matchAll(regex)) {
      spans.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  return spans;
}

/** Applies every pattern; returns the text and the number of replacements. */
export function applyPatterns(text: string): { text: string; hits: number } {
  let hits = 0;
  let out = text;
  for (const { name, regex, keepPrefix } of REDACTION_PATTERNS) {
    out = out.replace(regex, (...args: unknown[]) => {
      hits += 1;
      const prefix = keepPrefix && typeof args[1] === 'string' ? args[1] : '';
      const suffix = name === 'userinfo' ? '@' : '';
      return `${prefix}[redacted:${name}]${suffix}`;
    });
  }
  return { text: out, hits };
}

export function matchesPattern(text: string): boolean {
  return REDACTION_PATTERNS.some(({ regex }) => {
    regex.lastIndex = 0;
    const found = regex.test(text);
    regex.lastIndex = 0;
    return found;
  });
}
