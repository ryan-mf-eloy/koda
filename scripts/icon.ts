import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import sharp from 'sharp';

/**
 * The icon of Koda, drawn once: two eyes on a dark ground. `pnpm icon` writes the pictures that
 * electron-builder turns into the icon of each system (L29 §5.1), and the app of a phone takes its
 * own from the same drawing (L24 §5.12).
 */
const EYES =
  '<circle cx="12" cy="15" r="2.5" fill="#fafafa"/><circle cx="20" cy="15" r="2.5" fill="#fafafa"/>';
const drawing = (ground: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${ground}${EYES}</svg>\n`;

/** To the edge: a phone cuts the corners itself. */
export const ICON = drawing('<rect width="32" height="32" fill="#171717"/>');
/** With its own corners, for the systems that show a picture as it is. */
const ROUND = drawing('<rect width="32" height="32" rx="7" fill="#171717"/>');
/** macOS wants a border of a tenth around it, or it looks larger than every other icon. */
const MAC = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3.884 -3.884 39.768 39.768"><rect width="32" height="32" rx="7.2" fill="#171717"/>${EYES}</svg>\n`;

/** The committed pictures, next to the config that names them. */
export const PICTURES = { 'icon.png': ROUND, 'icon-mac.png': MAC } as const;
export const ICON_SIZE = 1024;

/** `density` draws the shapes at their final size instead of making a small picture larger. */
export const picture = (svg: string, size: number) =>
  sharp(Buffer.from(svg), { density: (72 * size) / 32 })
    .resize(size, size)
    .png({ compressionLevel: 9 });

if (process.argv[1] === import.meta.filename)
  for (const [name, svg] of Object.entries(PICTURES))
    writeFileSync(
      join(import.meta.dirname, 'package/icon', name),
      await picture(svg, ICON_SIZE).toBuffer(),
    );
