/**
 * `koda-core serve` (L01 §5.13): runs a headless Core until a signal. With `--dev-attach` it
 * serves the RPC contract to the `dev:web` browser over loopback WebSocket (`dev-attach.ts`);
 * without it there is no listener before L24 adds remote access. SIGINT/SIGTERM run the drain of
 * §5.5 with a 15 s deadline.
 */
import { createWsServer, openCoreWithRestore, type Core, type CorePorts } from '../api';
import {
  EXIT_CODES,
  KodaError,
  dataDirLayout,
  type CoreConfig,
  type ServeOptions,
} from '../kernel';
import { checkDevAttach, startDevAttach, type DevAttachServer } from './dev-attach';

export const SIGNAL_DRAIN_DEADLINE_MS = 15_000;

export interface Serving {
  readonly core: Core;
  readonly devAttach: DevAttachServer | undefined;
  /** Drains and closes; resolves with the exit code. */
  stop(): Promise<number>;
}

/**
 * Checks the dev-attach rules, opens the Core and starts listening. Throws `core.invalid_config`
 * (exit 2) when dev attach is refused, or the Core's boot error.
 */
export async function startServe(
  config: CoreConfig,
  serve: ServeOptions,
  ports: CorePorts,
): Promise<Serving> {
  if (serve.devAttach) {
    const check = checkDevAttach(serve, config.dataDir);
    if (!check.ok) {
      throw new KodaError('core.invalid_config', { detail: `dev-attach: ${check.reason}` });
    }
    if (check.warning) ports.logger.warn('dev attach on a data dir without the dev marker');
  }
  const core = await openCoreWithRestore(config, ports);
  let devAttach: DevAttachServer | undefined;
  try {
    if (serve.devAttach) {
      const ws = createWsServer(core, 'dev-attach');
      devAttach = await startDevAttach({
        attach: (socket, context) => ws.attach(socket, context),
        layout: dataDirLayout(config.dataDir),
        serve,
        clock: ports.clock,
        logger: ports.logger,
      });
    }
  } catch (error) {
    core.close();
    throw error;
  }
  core.markReady();

  let stopping: Promise<number> | undefined;
  return {
    core,
    devAttach,
    stop() {
      stopping ??= (async () => {
        try {
          await devAttach?.close();
          await core.drain('signal', SIGNAL_DRAIN_DEADLINE_MS);
          return EXIT_CODES.clean;
        } catch (error) {
          ports.logger.error('shutdown failed', { error });
          return EXIT_CODES.internal;
        }
      })();
      return stopping;
    },
  };
}
