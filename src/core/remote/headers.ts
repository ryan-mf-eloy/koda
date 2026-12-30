/** The headers of every answer (L24 §5.3 rule 4). None of them lets another origin read it. */

/**
 * The policy of the desktop renderer (L03, `src/main/protocol.ts`) and the web manifest, without which
 * a phone cannot keep the app on its home screen. `headers.test.ts` compares.
 */
export const SHELL_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: koda-img: koda-blob:",
  "media-src 'self' data: blob: koda-blob:",
  'frame-src koda-frame: koda-artifact:',
  "font-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ');

export function answerHeaders(options: { secure: boolean; path?: string }): Record<string, string> {
  return {
    'Content-Security-Policy': SHELL_CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': options.path?.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : options.path === undefined || options.path === '/' || options.path === '/pair'
        ? 'no-store'
        : 'no-cache',
    ...(options.secure ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
    // One connection, one answer: nothing waits here for a second request.
    Connection: 'close',
  };
}
