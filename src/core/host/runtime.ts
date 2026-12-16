import { appendFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import {
  createIdGenerator,
  createLogger,
  dataDirLayout,
  ensureDataDir,
  loadCoreConfig,
  realClock,
  streamSink,
  type CoreConfig,
  type LogSink,
  type Logger,
} from '../kernel';
import { createSecretRedactor, secretLogRedactor } from '../api';
import type { CoreNetwork, CorePorts, EventLoopMonitor, OsUser } from '../api';

/**
 * The OS account from `os.userInfo()`. The platform full-name lookup of L26 §5.3 is P5's; until
 * then the full name is unknown.
 */
const osUser: OsUser = {
  homeDir: homedir(),
  info: () =>
    Promise.resolve({ username: userInfo().username, fullName: null, homeDir: homedir() }),
};

/**
 * Event-loop delay of this thread from `perf_hooks` (L01 §8): the mean of the last window, reset
 * on every read so a pong reports recent lag rather than the lifetime average.
 */
export function eventLoopMonitor(): EventLoopMonitor {
  const histogram = monitorEventLoopDelay({ resolution: 20 });
  histogram.enable();
  return {
    lagMs() {
      const mean = histogram.mean;
      histogram.reset();
      // Nanoseconds; NaN before the first sample.
      return Number.isFinite(mean) ? Math.max(0, mean / 1e6) : 0;
    },
  };
}

/**
 * `logs/core-YYYY-MM-DD.jsonl` (L01 §2), the day taken from each record's own `at` (UTC), so a
 * Core that runs past midnight writes the next day's file. Synchronous appends so nothing is lost
 * on the explicit `process.exit` of a utility process.
 */
export function dailyFileSink(
  dir: string,
  append: (file: string, line: string) => void = (file, line) =>
    appendFileSync(file, line, { mode: 0o600 }),
): LogSink {
  return (record) => {
    append(join(dir, `core-${record.at.slice(0, 10)}.jsonl`), `${JSON.stringify(record)}\n`);
  };
}

/**
 * Network settings from the Core's environment: `HTTPS_PROXY`/`NO_PROXY` (either case), and in
 * test builds only `KODA_TEST_PROVIDER_BASE` (L28 §5.3), which points every brand at the fake
 * provider server.
 */
export function networkFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  testHooks: boolean = __KODA_TEST_HOOKS__,
): CoreNetwork {
  const nonEmpty = (v: string | undefined) => (v === undefined || v === '' ? undefined : v);
  const testBase = testHooks ? nonEmpty(env['KODA_TEST_PROVIDER_BASE']) : undefined;
  return {
    proxy: {
      httpsProxy: nonEmpty(env['HTTPS_PROXY']) ?? nonEmpty(env['https_proxy']),
      noProxy: nonEmpty(env['NO_PROXY']) ?? nonEmpty(env['no_proxy']),
    },
    ...(testBase === undefined ? {} : { testProviderBase: testBase }),
  };
}

/** Production ports shared by both hosts: real clock, ULIDs, logs to stderr and the data dir. */
export function productionPorts(
  argv: string[],
  loaded?: CoreConfig,
): {
  config: CoreConfig;
  ports: CorePorts;
  logger: Logger;
} {
  const config =
    loaded ??
    loadCoreConfig(argv, {
      platform: process.platform,
      home: homedir(),
      env: process.env,
    });
  const layout = dataDirLayout(config.dataDir);
  ensureDataDir(layout);
  const sinks: LogSink[] = [dailyFileSink(layout.logs), streamSink(process.stderr)];
  // L03 §5.6: the vault's redactor masks every line of this process, the Core's and the host's.
  const redactor = createSecretRedactor();
  const logger = createLogger({
    clock: realClock,
    sinks,
    level: config.logLevel,
    bindings: { pid: process.pid },
    redact: secretLogRedactor(redactor),
  });
  const electron = process.versions['electron'];
  const ports: CorePorts = {
    clock: realClock,
    ids: createIdGenerator(realClock),
    logger,
    runtime: {
      platform: process.platform,
      node: process.versions.node,
      ...(electron ? { electron } : {}),
      arch: process.arch,
    },
    osUser,
    eventLoop: eventLoopMonitor(),
    redactor,
    network: networkFromEnv(process.env),
  };
  return { config, ports, logger };
}
