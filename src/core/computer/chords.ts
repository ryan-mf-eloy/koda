/**
 * The chords that leave the program in front of the person (L23 §5.6). Each asks every time.
 */

const ALIASES: Readonly<Record<string, string>> = {
  control: 'ctrl',
  command: 'cmd',
  meta: 'cmd',
  super: 'cmd',
  super_l: 'cmd',
  super_r: 'cmd',
  win: 'cmd',
  windows: 'cmd',
  option: 'alt',
  opt: 'alt',
  altgr: 'alt',
  right_alt: 'alt',
  escape: 'esc',
  del: 'delete',
  return: 'enter',
  kp_enter: 'enter',
  ' ': 'space',
};

/** One name for each key, and the modifiers in one order. */
export function chordName(keys: readonly string[]): string {
  const names = keys.map((key) => {
    const lower = key === ' ' ? key : key.trim().toLowerCase();
    return Object.hasOwn(ALIASES, lower) ? (ALIASES[lower] ?? lower) : lower;
  });
  return [...new Set(names)].sort().join('+');
}

const named = (...chords: string[]) => new Set(chords.map((chord) => chordName(chord.split('+'))));

const MAC = named(
  ...['cmd+q', 'cmd+tab', 'cmd+space', 'cmd+alt+esc', 'ctrl+cmd+q'],
  // Backwards through the programs, and the one that also closes them all at sign-out.
  ...['cmd+shift+tab', 'cmd+shift+q', 'cmd+alt+shift+q'],
  ...['cmd+shift+3', 'cmd+shift+4', 'cmd+shift+5'],
);
const WINDOWS = named('alt+f4', 'alt+tab', 'alt+shift+tab', 'ctrl+alt+delete', 'ctrl+shift+esc');
const LINUX = named('alt+f4', 'alt+tab', 'alt+shift+tab', 'ctrl+alt+t', 'ctrl+alt+delete');

/** The Windows key, or Super, opens the menu of the system alone and with every other key. */
export function isSystemChord(platform: NodeJS.Platform, keys: readonly string[]): boolean {
  const name = chordName(keys);
  if (platform === 'darwin') return MAC.has(name);
  if (name.split('+').includes('cmd')) return true;
  if (platform === 'win32') return WINDOWS.has(name);
  return LINUX.has(name) || /^alt\+ctrl\+f\d{1,2}$/.test(name);
}

/** `cmd+shift+4` or `ctrl++`. The last one is the key. */
export function splitChord(text: string): string[] {
  const keys = text.trim() === '' ? [text] : text.trim().split('+');
  // A plus that is itself the key leaves two empty parts.
  if (keys.length > 1 && keys.at(-1) === '' && keys.at(-2) === '') keys.splice(-2, 2, '+');
  return keys.map((key) => (key.length > 1 ? key.trim() : key));
}
