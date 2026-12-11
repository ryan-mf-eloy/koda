/**
 * Core entry inside an Electron `utilityProcess` (L01 §3.1, §3.6). Boots the Core, reports
 * `ready`/`fatal` to main over `process.parentPort`, and serves each client port main attaches.
 * Never imports `electron`: `parentPort` is typed structurally. Shutdown is explicit because a
 * utility process does not exit when its event loop drains (ADR 0002).
 */
import { CoreToMainSchema, MainToCoreSchema, type CoreToMain } from '@koda/contracts/host-bridge';
import { createPortServer, openCore, type Core, type SupportedMessagePort } from '../api';
import { EXIT_CODES, asKodaError, exitCodeFor, realClock } from '../kernel';
import { productionPorts } from './runtime';

interface ParentMessageEvent {
  data: unknown;
  ports: SupportedMessagePort[];
}

interface ParentPort {
  on(event: 'message', listener: (event: ParentMessageEvent) => void): void;
  postMessage(message: unknown): void;
}

const parentPort = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!parentPort) {
  process.stderr.write('electron-entry must run in an Electron utilityProcess\n');
  process.exit(EXIT_CODES.usage);
}

function send(message: CoreToMain): void {
  parentPort?.postMessage(CoreToMainSchema.parse(message));
}

const started = realClock.now();
let core: Core | undefined;
try {
  const { config, ports } = productionPorts(process.argv.slice(2));
  core = openCore(config, ports);
  send({
    type: 'ready',
    coreEpoch: config.coreEpoch,
    bootMs: realClock.now() - started,
    safeMode: config.safeMode,
  });
} catch (error) {
  const koda = asKodaError(error);
  process.stderr.write(`core boot failed: ${koda.code} ${koda.detail ?? ''}\n`);
  send({ type: 'fatal', error: koda.toJSON() });
  process.exit(exitCodeFor(koda));
}

const opened = core;
const server = createPortServer(opened);
let stopping = false;

function shutdown(code: number): void {
  if (stopping) return;
  stopping = true;
  try {
    opened.close();
  } catch (error) {
    opened.ports.logger.error('shutdown failed', { error });
    code = EXIT_CODES.internal;
  }
  process.exit(code);
}

parentPort.on('message', (event) => {
  const parsed = MainToCoreSchema.safeParse(event.data);
  if (!parsed.success) {
    opened.ports.logger.warn('ignored malformed host-bridge message');
    return;
  }
  const message = parsed.data;
  switch (message.type) {
    case 'attachClient': {
      const port = event.ports[0];
      if (!port) return;
      server.attach(port, { principal: message.principal, clientId: message.clientId });
      opened.ports.logger.info('client attached', { clientId: message.clientId });
      break;
    }
    case 'detachClient':
      opened.ports.logger.info('client detached', { clientId: message.clientId });
      break;
    case 'prepareShutdown':
      opened.ports.logger.info('shutdown requested', { reason: message.reason });
      shutdown(EXIT_CODES.clean);
      break;
  }
});

process.on('SIGTERM', () => shutdown(EXIT_CODES.clean));
process.on('SIGINT', () => shutdown(EXIT_CODES.clean));
