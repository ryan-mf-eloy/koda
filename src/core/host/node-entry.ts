/**
 * Headless Core entry (`koda-core`, L01 §5.13). M0: opens the Core on its data dir, prints
 * `system.info` as JSON and exits. Serving over WebSocket arrives in M1.
 */
import { openCore } from '../api';
import { EXIT_CODES, asKodaError, exitCodeFor } from '../kernel';
import { productionPorts } from './runtime';

async function main(): Promise<number> {
  const { config, ports } = productionPorts(process.argv.slice(2));
  const core = openCore(config, ports);
  try {
    // The Core reading itself: no RPC principal involved (main's `system` client may only call
    // `feed.changes` and `settings.all`, L01 §5.9).
    process.stdout.write(`${JSON.stringify(core.info(), null, 2)}\n`);
    return EXIT_CODES.clean;
  } finally {
    core.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    const koda = asKodaError(error);
    process.stderr.write(
      `koda-core: ${koda.code} ${JSON.stringify(koda.messageRef.params ?? {})}\n`,
    );
    process.exit(exitCodeFor(koda));
  },
);
