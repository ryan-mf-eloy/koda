import { appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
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
import type { CorePorts } from '../api';

/** Production ports shared by both hosts: real clock, ULIDs, logs to stderr and the data dir. */
export function productionPorts(argv: string[]): {
  config: CoreConfig;
  ports: CorePorts;
  logger: Logger;
} {
  const config = loadCoreConfig(argv, {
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
  const logger = createLogger({
    clock: realClock,
    sinks,
    level: config.logLevel,
    bindings: { pid: process.pid },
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
    },
  };
  return { config, ports, logger };
}
