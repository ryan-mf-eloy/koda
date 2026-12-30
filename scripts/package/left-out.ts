/**
 * Packages that `out/renderer` holds already, or that only a browser loads. electron-builder takes
 * every production dependency along, and these are more than half of the archive. A test compares the
 * list with the imports of the processes that run from the package.
 */
export const RENDERER_ONLY = [
  '@fontsource-variable/inter',
  '@fontsource-variable/jetbrains-mono',
  '@lobehub/icons-static-svg',
  '@modelcontextprotocol/ext-apps',
  '@xterm/addon-fit',
  '@xterm/xterm',
  'class-variance-authority',
  'cmdk',
  'drizzle-orm',
  'i18next',
  'lucide-react',
  'motion',
  'qr',
  'radix-ui',
  'react-dom',
  'react-i18next',
  'react-markdown',
  'react-router',
  'shiki',
  'simple-icons',
  'tailwind-merge',
  'zustand',
] as const;
/** What only those bring, and the build of the embedder for a browser. */
const BROUGHT = [
  '@radix-ui/*',
  '@shikijs/*',
  'framer-motion',
  'motion-dom',
  'motion-utils',
  'onnxruntime-web',
];

/** Builds of one package for other loaders. Koda is ESM, and its OCR uses the LSTM engine alone. */
const OTHER_BUILDS = [
  'better-sqlite3/{deps,src}/**',
  'exceljs/dist/**',
  'gpt-tokenizer/{cjs,data,dist,src}/**',
  'mediabunny/{dist/bundles,src}/**',
  'node-pty/{deps,src,third_party}/**',
  'officeparser/dist/officeparser.browser*',
  'pdfjs-dist/**/*.min.mjs',
  'playwright-core/lib/vite/**',
  'tesseract.js-core/*.wasm.js',
  'tesseract.js-core/tesseract-core{,-simd,-relaxedsimd}.{js,wasm}',
];

export const LEFT_OUT: string[] = [
  ...[...RENDERER_ONLY, ...BROUGHT].map((name) => `!**/node_modules/${name}/**`),
  ...OTHER_BUILDS.map((files) => `!**/node_modules/${files}`),
  '!**/*.map',
];
