import { Buffer } from 'node:buffer';
import { DriverRefusal } from '../device';
import type { XConnection } from './connection';
import { readKeymap, spareSymbols, symbolOf, type Keymap } from './keymap';
import {
  changeKeyboardMapping,
  fakeKey,
  getInputFocus,
  getKeyboardMapping,
  queryExtension,
  queryPointer,
} from './wire';

const SHIFT_L = 0xffe1;
const LOCK_MASK = 0x02;
/** The bits of the chosen layout. */
const GROUP_MASK = 0x6000;
/**
 * A program reads the new keyboard some time after the change, so a key pressed at once still has
 * its old character there. Measured with Chromium (docs/research/spikes/desktop-driver-x11.md).
 */
const SETTLE_MS = 100;
/** A keyboard has some 40 free keys. A few are enough and leave the rest to others. */
const MAX_BORROWED = 16;

export interface Typist {
  /** What comes next, so that the free keys change once and not for each character. */
  expect(text: string): void;
  type(character: string): Promise<void>;
  close(): void;
}

/**
 * Types on X11 (R4541). `robotjs` cuts a character to a byte, so `ã` presses nothing. This presses
 * the key that has the character, or gives the character to a free key first.
 */
export function createTypist(
  connection: XConnection,
  options: { wait(ms: number): Promise<void> },
): Typist {
  const { minKeycode, maxKeycode, root } = connection.setup;
  let extension: number | undefined;
  let keymap: Keymap | undefined;
  /** Symbol to key, the one used last at the end. */
  const borrowed = new Map<number, number>();
  let ahead: number[] = [];

  async function load(): Promise<Keymap> {
    if (extension === undefined) {
      const reply = await connection.ask(queryExtension('XTEST'));
      if (reply.readUInt8(8) !== 1) throw new DriverRefusal('computer.unsupported');
      extension = reply.readUInt8(9);
    }
    if (keymap && !connection.keyboardChanged()) return keymap;
    const count = maxKeycode - minKeycode + 1;
    const reply = await connection.ask(getKeyboardMapping(minKeycode, count));
    const symbols: number[] = [];
    for (let at = 32; at + 4 <= reply.length; at += 4) symbols.push(reply.readUInt32LE(at));
    keymap = readKeymap(minKeycode, reply.readUInt8(1), symbols);
    return keymap;
  }

  /** Gives free keys to this character and to the ones that come after it, all at once. */
  async function borrow(symbol: number, map: Keymap): Promise<number> {
    const known = borrowed.get(symbol);
    if (known !== undefined) {
      borrowed.delete(symbol);
      borrowed.set(symbol, known);
      return known;
    }
    const wanted = [...new Set([symbol, ...ahead.filter((next) => !map.find(next))])]
      .filter((next) => !borrowed.has(next))
      .slice(0, MAX_BORROWED);
    const taken = new Set(borrowed.values());
    const free = map.spare
      .filter((key) => !taken.has(key))
      .slice(0, Math.max(0, MAX_BORROWED - borrowed.size));
    // The last character on a key is read before the key gets another one.
    if (free.length < wanted.length && borrowed.size > 0) await options.wait(SETTLE_MS);
    for (const next of wanted) {
      let keycode = free.shift();
      if (keycode === undefined) {
        const [oldest] = borrowed;
        // A key of this round is not free again before it was pressed.
        if (!oldest || wanted.includes(oldest[0])) break;
        borrowed.delete(oldest[0]);
        keycode = oldest[1];
      }
      borrowed.set(next, keycode);
      connection.send(changeKeyboardMapping(keycode, spareSymbols(next)));
    }
    const keycode = borrowed.get(symbol);
    if (keycode === undefined) throw new DriverRefusal('computer.unsupported');
    await connection.ask(getInputFocus());
    await options.wait(SETTLE_MS);
    return keycode;
  }

  return {
    expect(text) {
      ahead = [...text].map(symbolOf);
    },
    async type(character) {
      ahead.shift();
      const map = await load();
      const state = (await connection.ask(queryPointer(root))).readUInt16LE(24);
      const symbol = symbolOf(character);
      const own = (state & GROUP_MASK) === 0 ? map.find(symbol) : undefined;
      const letter = character.toLowerCase() !== character.toUpperCase();
      const keycode = own?.keycode ?? (await borrow(symbol, map));
      const locked = (state & LOCK_MASK) !== 0 && letter;
      const shift =
        own !== undefined && own.shift !== locked ? map.find(SHIFT_L)?.keycode : undefined;
      if (extension === undefined) return;
      const keys = [
        ...(shift === undefined ? [] : [fakeKey(extension, shift, true)]),
        fakeKey(extension, keycode, true),
        fakeKey(extension, keycode, false),
        ...(shift === undefined ? [] : [fakeKey(extension, shift, false)]),
      ];
      connection.send(Buffer.concat(keys));
      await connection.ask(getInputFocus());
    },
    close() {
      // Programs that still read an event would lose its character, so the keys stay as they are.
      connection.close();
    },
  };
}
