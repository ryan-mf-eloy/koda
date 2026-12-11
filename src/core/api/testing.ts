import { tempDir, testKernel } from '../kernel/testing';
import type { CoreConfig } from '../kernel';
import { openCore, type Core } from './compose';

/** Opens a real Core on a temp data dir with the fake kernel. Test-only. */
export function openTestCore(overrides: Partial<CoreConfig> = {}, dataDir?: string) {
  const dir = dataDir ? undefined : tempDir();
  const kernel = testKernel();
  const config: CoreConfig = {
    flavour: 'headless',
    dataDir: dataDir ?? dir?.path ?? '',
    coreEpoch: 1,
    appVersion: '9.9.9-test',
    safeMode: false,
    logLevel: 'debug',
    ...overrides,
  };
  const core: Core = openCore(config, {
    ...kernel,
    runtime: { platform: 'linux', node: '22.0.0' },
    freeDiskBytes: () => undefined,
  });
  return {
    ...kernel,
    core,
    dataDir: config.dataDir,
    close() {
      core.close();
      dir?.cleanup();
    },
  };
}
