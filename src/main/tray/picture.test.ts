import { describe, expect, it } from 'vitest';
import { trayPicture, type TrayLook } from './picture';

const LOOKS: TrayLook[] = ['normal', 'controlling', 'paused'];
/** BGRA of the dot at this part of the picture. */
function dot(pixels: Buffer, size: number, x: number, y: number) {
  const at = (Math.floor(y * size) * size + Math.floor(x * size)) * 4;
  return [...pixels.subarray(at, at + 4)];
}

describe('the pictures of the tray', () => {
  it.each([16, 20, 24, 32, 48, 22, 44])(
    'has every look at %i dots a side, each its own',
    (size) => {
      const all = LOOKS.flatMap((look) =>
        [false, true].map((template) => trayPicture(look, size, template)),
      );
      for (const pixels of all) {
        expect(pixels).toHaveLength(size * size * 4);
        // Colours multiplied by the alpha can never be over it.
        for (let at = 0; at < pixels.length; at += 4)
          expect(Math.max(...pixels.subarray(at, at + 3))).toBeLessThanOrEqual(pixels[at + 3] ?? 0);
      }
      expect(new Set(all.map((pixels) => pixels.toString('base64'))).size).toBe(all.length);
    },
  );

  it('draws white eyes on a ground, and shuts them for a pause', () => {
    const eye = [10.5 / 32, 15.5 / 32] as const;
    expect(dot(trayPicture('normal', 32, false), 32, ...eye)).toEqual([0xfa, 0xfa, 0xfa, 0xff]);
    expect(dot(trayPicture('normal', 32, false), 32, 0.5, 0.2)).toEqual([0x17, 0x17, 0x17, 0xff]);
    expect(dot(trayPicture('controlling', 32, false), 32, 0.5, 0.2)).toEqual([
      ...[0x26, 0x26, 0xc8, 0xff],
    ]);
    // Above the middle of the eye: open, and shut.
    const above = [10.5 / 32, 12.9 / 32] as const;
    expect(dot(trayPicture('normal', 32, false), 32, ...above)[0]).toBeGreaterThan(0x80);
    expect(dot(trayPicture('paused', 32, false), 32, ...above)[0]).toBe(0x17);
  });

  it('gives macOS only an alpha, with holes for the eyes', () => {
    const pixels = trayPicture('normal', 32, true);
    expect(dot(pixels, 32, 10.5 / 32, 15.5 / 32)).toEqual([0, 0, 0, 0]);
    expect(dot(pixels, 32, 0.5, 0.2)).toEqual([0, 0, 0, 0xff]);
    expect(dot(pixels, 32, 0, 0)[3]).toBeLessThan(0x80);
  });
});
