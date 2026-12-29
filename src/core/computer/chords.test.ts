import { expect, it } from 'vitest';
import { isSystemChord, splitChord } from './chords';
import { copies, moves, pageChord } from './tools/keys';

it.each([
  ['darwin', 'cmd+q', 'cmd+w'],
  ['darwin', 'Command + Space', 'cmd+s'],
  ['darwin', 'cmd+shift+4', 'cmd+shift+6'],
  ['darwin', 'q+meta', 'alt+f4'],
  ['win32', 'alt+f4', 'ctrl+f4'],
  ['win32', 'win', 'ctrl+esc'],
  ['win32', 'super+r', 'ctrl+r'],
  ['win32', 'ctrl+shift+esc', 'shift+esc'],
  ['linux', 'ctrl+alt+t', 'ctrl+t'],
  ['linux', 'Control+Alt+F2', 'ctrl+f2'],
  ['linux', 'super_l', 'shift'],
] as const)(
  'L23 AC 40: on %s "%s" is a chord of the system and "%s" is not',
  (platform, yes, no) => {
    expect(isSystemChord(platform, splitChord(yes))).toBe(true);
    expect(isSystemChord(platform, splitChord(no))).toBe(false);
  },
);

it('splits a chord whose key is a plus or a space', () => {
  expect(splitChord('ctrl++')).toEqual(['ctrl', '+']);
  expect(splitChord('+')).toEqual(['+']);
  expect(splitChord(' ')).toEqual([' ']);
});

it('reads one chord of a page and refuses more than one', () => {
  expect(pageChord('ctrl+a')?.press).toBe('Control+a');
  expect(pageChord('Return')?.press).toBe('Enter');
  expect(pageChord('f5')?.press).toBe('F5');
  expect(pageChord('a+b')).toBeNull();
  expect(pageChord('hello')).toBeNull();
});

it('L23 AC 8: knows each way to copy with the keyboard', () => {
  const copy = (keys: string) => {
    const chord = pageChord(keys);
    return chord !== null && copies(chord);
  };
  for (const keys of [
    'ctrl+c',
    'Meta+C',
    'ControlOrMeta+x',
    'ctrl+shift+c',
    'ctrl+insert',
    'shift+delete',
  ])
    expect(copy(keys), keys).toBe(true);
  for (const keys of ['c', 'ctrl+v', 'Delete', 'shift+insert', 'shift+c'])
    expect(copy(keys), keys).toBe(false);
});

it('L23 §5.5: only keys that move are free of an escalation', () => {
  const free = (keys: string) => {
    const chord = pageChord(keys);
    return chord !== null && moves(chord);
  };
  expect(['Tab', 'shift+Tab', 'Down', 'PageDown'].every(free)).toBe(true);
  expect(['Enter', 'Space', 'ctrl+Tab', 'x', 'Delete'].some(free)).toBe(false);
});
