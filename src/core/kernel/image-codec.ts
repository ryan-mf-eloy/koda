import Module, { createRequire } from 'node:module';
import type Sharp from 'sharp';

const fromWorker = createRequire(import.meta.url);
let codec: typeof Sharp | undefined;

function loadSharp(): typeof Sharp {
  if (process.platform !== 'linux' || !process.versions['electron'])
    return fromWorker('sharp') as typeof Sharp;

  // Electron and libvips can resolve GObject calls against different GLib copies (ADR 0053).
  const wasm = fromWorker.resolve('@img/sharp-wasm32/sharp.node');
  const hook = Module.registerHooks({
    resolve(specifier, context, next) {
      const native = specifier.endsWith('.node') && specifier.includes('sharp-linux');
      return next(native ? wasm : specifier, context);
    },
  });
  try {
    return fromWorker('sharp') as typeof Sharp;
  } finally {
    hook.deregister();
  }
}

export function imageCodec(): typeof Sharp {
  if (!codec) {
    const sharp = loadSharp();
    sharp.cache(false);
    sharp.concurrency(1);
    codec = sharp;
  }
  return codec;
}
