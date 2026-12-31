import { describe, expect, it } from 'vitest';
import { homeMask } from './mask';

describe('home mask', () => {
  it('L29 AC 15: the home folder of macOS and Linux is ~, and another person stays another', () => {
    const mask = homeMask(['/home/ana', '/data/people/ana/']);
    expect(mask('open /home/ana/work/x.ts and /home/ana.')).toBe('open ~/work/x.ts and ~.');
    expect(mask('file:///data/people/ana/a%20b')).toBe('file://~/a%20b');
    expect(mask('/home/anabel/x /home/ana-2/x /home/ana_b')).toBe(
      '/home/anabel/x /home/ana-2/x /home/ana_b',
    );
  });

  it.each([
    ['as it is', 'C:\\Users\\Ana B\\work', '~\\work'],
    ['as JSON writes it', JSON.stringify({ p: 'C:\\Users\\Ana B\\work' }), '{"p":"~\\\\work"}'],
    [
      'as JSON in JSON',
      JSON.stringify(JSON.stringify('C:\\Users\\Ana B\\x')),
      '"\\"~\\\\\\\\x\\""',
    ],
    ['with slashes', 'c:/users/ana b/work', '~/work'],
    ['as an address', 'file:///C:/Users/Ana%20B/work', 'file:///~/work'],
    ['in capitals', 'C:\\USERS\\ANA B\\WORK', '~\\WORK'],
  ])('L29 AC 15: a home folder of Windows %s', (_form, text, masked) => {
    expect(homeMask(['C:\\Users\\Ana B'])(text)).toBe(masked);
  });

  it('L29 AC 15: a name with letters that JSON or an address writes in another way', () => {
    const mask = homeMask(['/home/joão "j" (x)+']);
    const path = '/home/joão "j" (x)+/w';
    expect(mask(path)).toBe('~/w');
    expect(mask(JSON.stringify({ path }))).toBe('{"path":"~/w"}');
    expect(mask(encodeURI(path))).toBe('~/w');
  });

  it('L29 AC 15: a home folder at the root masks nothing', () => {
    expect(homeMask(['/', ''])('/etc/hosts')).toBe('/etc/hosts');
  });
});
