import { Buffer } from 'node:buffer';

/** What the tray says without words. */
export type TrayLook = 'normal' | 'controlling' | 'paused';

/** The icon of Koda has 32 units a side (`scripts/icon.ts`). Its eyes are larger here. */
const UNITS = 32;
const EYES = [10.5, 21.5];
const EYE_Y = 15.5;
const EYE = 3.75;
/** Eyes that are shut: everything is paused. */
const LID = { width: 4.25, height: 1.5 };
const CORNER = 7;

const DARK = [0x17, 0x17, 0x17] as const;
/** The red of the badge. Only here is somebody else at the mouse. */
const RED = [0xc8, 0x26, 0x26] as const;
const EYE_WHITE = [0xfa, 0xfa, 0xfa] as const;

/** Samples along one side of a dot, for soft edges. */
const FINE = 4;

function onGround(look: TrayLook, x: number, y: number): boolean {
  const middle = UNITS / 2;
  if (look === 'controlling') return Math.hypot(x - middle, y - middle) <= middle;
  const [dx, dy] = [Math.abs(x - middle), Math.abs(y - middle)];
  const inner = middle - CORNER;
  return dx <= inner || dy <= inner || Math.hypot(dx - inner, dy - inner) <= CORNER;
}

function inEye(look: TrayLook, x: number, y: number): boolean {
  return EYES.some((middle) =>
    look === 'paused'
      ? Math.abs(x - middle) <= LID.width && Math.abs(y - EYE_Y) <= LID.height
      : Math.hypot(x - middle, y - EYE_Y) <= EYE,
  );
}

/**
 * The picture for `nativeImage.createFromBitmap`: BGRA, each colour already multiplied by its
 * alpha. A `template` has only alpha, and macOS gives it the colour of the menu bar: there the
 * eyes are holes.
 */
export function trayPicture(look: TrayLook, size: number, template: boolean): Buffer {
  const pixels = Buffer.alloc(size * size * 4);
  const step = UNITS / size / FINE;
  const ground = look === 'controlling' ? RED : DARK;
  for (let row = 0; row < size; row += 1)
    for (let column = 0; column < size; column += 1) {
      let [red, green, blue, alpha] = [0, 0, 0, 0];
      for (let part = 0; part < FINE * FINE; part += 1) {
        const x = (column * FINE + (part % FINE) + 0.5) * step;
        const y = (row * FINE + Math.floor(part / FINE) + 0.5) * step;
        if (!onGround(look, x, y)) continue;
        const eye = inEye(look, x, y);
        if (template && eye) continue;
        alpha += 255;
        if (template) continue;
        const [r, g, b] = eye ? EYE_WHITE : ground;
        red += r;
        green += g;
        blue += b;
      }
      const dot = [blue, green, red, alpha].map((sum) => Math.round(sum / (FINE * FINE)));
      pixels.set(dot, (row * size + column) * 4);
    }
  return pixels;
}
