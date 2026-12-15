import { describe, expect, it } from 'vitest';
import { normaliseHost, parseAuthority, parseProxyHead } from './http-head';

const auth = `Proxy-Authorization: Basic ${Buffer.from('koda:tok').toString('base64')}`;

describe('proxy request heads (L09 §5.11; adv-m3 guardrails #20)', () => {
  it('plain HTTP forwards the allowed authority as Host, never the client one', () => {
    const head = [
      'GET http://files.pythonhosted.org/x?y=1 HTTP/1.1',
      'Host: attacker-on-same-cdn.example',
      auth,
      'Accept: */*',
      '',
      '',
    ].join('\r\n');
    const parsed = parseProxyHead(head);
    expect(parsed).toMatchObject({ host: 'files.pythonhosted.org', port: 80, token: 'tok' });
    expect(parsed?.upstreamHead).toContain('Host: files.pythonhosted.org\r\n');
    expect(parsed?.upstreamHead).not.toContain('attacker');
    expect(parsed?.upstreamHead).not.toMatch(/proxy-authorization/i);
  });

  it('host names are checked against the DNS grammar before any policy or lookup', () => {
    for (const bad of [
      'evil\0.pypi.org',
      'pypi.org%2e',
      'a b',
      'x..y',
      '-x.org',
      `${'a'.repeat(64)}.org`,
    ])
      expect(normaliseHost(bad), JSON.stringify(bad)).toBeNull();
    expect(normaliseHost('PyPI.org.')).toBe('pypi.org');
    expect(normaliseHost('::1')).toBe('::1');
    expect(parseAuthority('pypi.org%00:443', null)).toBeNull();
    expect(parseProxyHead(`CONNECT evil%00.test:443 HTTP/1.1\r\n${auth}\r\n\r\n`)).toBeNull();
    expect(parseProxyHead(`CONNECT PyPI.org.:443 HTTP/1.1\r\n${auth}\r\n\r\n`)?.host).toBe(
      'pypi.org',
    );
  });
});
