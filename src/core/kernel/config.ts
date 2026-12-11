import { parseArgs } from 'node:util';
import * as z from 'zod';
import { KodaError } from '@koda/contracts/errors';
import { defaultHeadlessDataDir, type PlatformDirs } from './paths';

/** Everything the Core needs to know at boot (L01 §5.2 step 1). */
export interface CoreConfig {
  flavour: 'desktop' | 'headless';
  dataDir: string;
  coreEpoch: number;
  appVersion: string | undefined;
  safeMode: boolean;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

const ConfigSchema = z.object({
  flavour: z.enum(['desktop', 'headless']),
  dataDir: z.string().min(1),
  coreEpoch: z.coerce.number().int().min(0),
  appVersion: z.string().min(1).optional(),
  safeMode: z.boolean(),
  logLevel: z.enum(['debug', 'info', 'warn', 'error']),
});

/**
 * Reads argv and env. `--data-dir` wins over `KODA_DATA_DIR`, which wins over the headless default.
 * The desktop flavour always receives `--data-dir` from main (which decides whether the env
 * override applies, L02 §5.1). Fails with `core.invalid_config`.
 */
export function loadCoreConfig(argv: string[], dirs: PlatformDirs): CoreConfig {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: true,
      options: {
        flavour: { type: 'string', default: 'headless' },
        'data-dir': { type: 'string' },
        'core-epoch': { type: 'string', default: '0' },
        'app-version': { type: 'string' },
        'safe-mode': { type: 'boolean', default: false },
        'log-level': { type: 'string', default: 'info' },
      },
    }));
  } catch (error) {
    throw new KodaError('core.invalid_config', { detail: (error as Error).message });
  }
  const dataDir = values['data-dir'] ?? dirs.env['KODA_DATA_DIR'] ?? defaultHeadlessDataDir(dirs);
  const parsed = ConfigSchema.safeParse({
    flavour: values.flavour,
    dataDir,
    coreEpoch: values['core-epoch'],
    appVersion: values['app-version'],
    safeMode: values['safe-mode'],
    logLevel: values['log-level'],
  });
  if (!parsed.success) {
    const paths = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new KodaError('core.invalid_config', { detail: `invalid: ${paths}` });
  }
  if (parsed.data.flavour === 'desktop' && values['data-dir'] === undefined) {
    throw new KodaError('core.invalid_config', { detail: 'desktop flavour needs --data-dir' });
  }
  return { ...parsed.data, appVersion: parsed.data.appVersion };
}
