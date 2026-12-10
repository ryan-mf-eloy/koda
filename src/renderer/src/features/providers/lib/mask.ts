/** Known key prefixes, longest first, so the masked form keeps the useful part. */
const prefixes = [
  'sk-ant-api03-',
  'sk-ant-',
  'sk-proj-',
  'sk-or-v1-',
  'sk-or-',
  'xai-',
  'sk-',
  'AIza',
  'gsk_',
];

/**
 * "sk-ant-api03-abc…xyz4f2a" → "sk-ant-…4f2a". Keeps the vendor prefix (minus long version tags)
 * and the last four characters; never shows more than 8 characters of the secret.
 */
export function maskKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '•'.repeat(Math.max(trimmed.length, 4));
  const prefix = prefixes.find((candidate) => trimmed.startsWith(candidate)) ?? '';
  const shown = prefix === 'sk-ant-api03-' ? 'sk-ant-' : prefix === 'sk-or-v1-' ? 'sk-or-' : prefix;
  return `${shown}…${trimmed.slice(-4)}`;
}

/** Dots of a plausible length for a hidden key, keeping its visible prefix and suffix. */
export function concealMasked(masked: string): string {
  const [head = '', tail = ''] = masked.split('…');
  return `${head}${'•'.repeat(24)}${tail}`;
}

/** Light sanity check before calling the provider. */
export function looksLikeKey(key: string): boolean {
  const trimmed = key.trim();
  return trimmed.length >= 16 && !/\s/.test(trimmed);
}
