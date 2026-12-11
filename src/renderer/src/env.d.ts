/** Build target, set by the Vite `define` in `vite.shared.ts` / `electron.vite.config.ts` (L30 §5.1). */
declare const __KODA_TARGET__: 'desktop' | 'web' | 'pwa';
/** True only in test builds (`--mode test`) and Vitest (M2 breakdown §2.6; `vite.shared.ts`). */
declare const __KODA_TEST_HOOKS__: boolean;
