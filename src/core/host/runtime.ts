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
  toIso,
  type CoreConfig,
  type LogSink,
  type Logger,
} from '../kernel';
import { createSecretRedactor, secretLogRedactor } from '../api';
import type { CorePorts, EventLoopMonitor, OsUser } from '../api';

/**
 * The OS account from `os.userInfo()`. The platform full-name lookup of L26 §5.3 is P5's; until
 * then the full name is unknown.
 */
const osUser: OsUser = {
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
  const day = toIso(realClock.now()).slice(0, 10);
  const file = join(layout.logs, `core-${day}.jsonl`);
  // Synchronous appends so nothing is lost on the explicit process.exit of a utility process.
  const fileSink = streamSink({
    write: (line: string) => appendFileSync(file, line, { mode: 0o600 }),
  });
  const sinks: LogSink[] = [fileSink, streamSink(process.stderr)];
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
  };
  return { config, ports, logger };
}
