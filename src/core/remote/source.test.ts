import { describe, expect, it } from 'vitest';
import { isLoopback, sourceOf } from './source';

const none = { configured: false, value: undefined };
const says = (value: string | undefined) => ({ configured: true, value });

describe('L24 §5.7: the source of a connection', () => {
  it('is the peer, and nobody for a loopback peer', () => {
    expect(sourceOf('192.168.1.20', none)).toBe('192.168.1.20');
    expect(sourceOf('::ffff:192.168.1.20', none)).toBe('192.168.1.20');
    for (const peer of ['127.0.0.1', '127.8.9.1', '::1', '::ffff:127.0.0.1', undefined])
      expect(sourceOf(peer, none)).toBeNull();
    expect(isLoopback('::ffff:10.0.0.1')).toBe(false);
  });

  it('takes the 64 bits of an IPv6 network, and the whole address on the same link', () => {
    expect(sourceOf('2001:db8:1:2:aaaa::1', none)).toBe('2001:db8:1:2::/64');
    expect(sourceOf('2001:0db8:0001:0002:1:2:3:4', none)).toBe('2001:db8:1:2::/64');
    expect(sourceOf('2001:db8::5', none)).toBe('2001:db8:0:0::/64');
    expect(sourceOf('fe80::a%en0', none)).toBe('fe80::a');
    expect(sourceOf('fe80::b%en0', none)).toBe('fe80::b');
  });

  it('believes the header only from the tunnel on this machine', () => {
    expect(sourceOf('127.0.0.1', says('203.0.113.9'))).toBe('203.0.113.9');
    expect(sourceOf('192.168.1.20', says('203.0.113.9'))).toBe('192.168.1.20');
    expect(sourceOf('127.0.0.1', says(undefined))).toBeNull();
    expect(sourceOf('127.0.0.1', { configured: false, value: '203.0.113.9' })).toBeNull();
  });

  it('takes the last of a list, because the client can write the others', () => {
    expect(sourceOf('127.0.0.1', says('198.51.100.1, 203.0.113.9'))).toBe('203.0.113.9');
    expect(sourceOf('127.0.0.1', says('a b\u0000'))).toBe('invalid');
    expect(sourceOf('127.0.0.1', says('x'.repeat(65)))).toBe('invalid');
  });
});
