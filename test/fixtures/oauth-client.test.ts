import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  KODA_CIMD_URL,
  KODA_OAUTH_REDIRECTS,
  oauthClientDocument,
  validateClientDocument,
} from '../../src/contracts/oauth';

describe('public OAuth metadata', () => {
  const fixture = 'https://koda.example.test/oauth/client.json';
  it('L16 AC 20 checks the deployed client id, its exact loopback redirects and the unset state', () => {
    const path = 'site/oauth/client.json';
    const document = existsSync(path)
      ? (JSON.parse(readFileSync(path, 'utf8')) as unknown)
      : undefined;
    expect(validateClientDocument(KODA_CIMD_URL, document)).toBe(true);
    const valid = oauthClientDocument(fixture);
    expect(validateClientDocument(fixture, JSON.parse(JSON.stringify(valid)) as unknown)).toBe(
      true,
    );
    expect(validateClientDocument(undefined, valid)).toBe(false);
    expect(validateClientDocument(fixture, undefined)).toBe(false);
    expect(
      validateClientDocument(fixture, {
        ...valid,
        client_id: 'https://other.example.test/oauth/client.json',
      }),
    ).toBe(false);
    expect(validateClientDocument(fixture, { ...valid, client_secret: 'bad-field' })).toBe(false);
    expect(KODA_OAUTH_REDIRECTS).toEqual(
      [47613, 47614, 47615].map((p) => 'http://127.0.0.1:' + p + '/oauth/callback'),
    );
    for (const redirect of [
      'https://external.example.test/',
      'http://127.0.0.1:47613/other',
      'http://localhost:47613/oauth/callback',
      KODA_OAUTH_REDIRECTS[1],
    ]) {
      expect(
        validateClientDocument(fixture, {
          ...valid,
          redirect_uris: [redirect, ...KODA_OAUTH_REDIRECTS.slice(1)],
        }),
      ).toBe(false);
    }
  });
  it('rejects malformed project configuration before generating a client document', () => {
    for (const bad of [
      'http://koda.example.test/oauth/client.json',
      'https://example.test/client.json',
      'https://example.test/oauth/client.json?x',
      'https://127.0.0.1/oauth/client.json',
      'https://x@example.test/oauth/client.json',
    ]) {
      expect(() => oauthClientDocument(bad)).toThrow();
    }
  });
});
