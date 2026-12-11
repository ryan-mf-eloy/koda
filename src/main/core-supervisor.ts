import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  MessageChannelMain,
  utilityProcess,
  type UtilityProcess,
  type WebContents,
} from 'electron';
import { CoreToMainSchema, type MainToCore } from '@koda/contracts/host-bridge';
import { CORE_PORT_CHANNEL, type CorePortMessage } from '@koda/contracts/desktop-ipc';

/** L01 §4.1 backoff delays; reset after 10 minutes in `running`. */
export const BACKOFF_MS = [500, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000] as const;
const STABLE_MS = 10 * 60 * 1_000;
const READY_TIMEOUT_MS = 30_000;
const STOP_DEADLINE_MS = 15_000;

export type SupervisorState =
  'idle' | 'starting' | 'running' | 'backoff' | 'failed' | 'stopping' | 'stopped';

export interface SupervisorOptions {
  dataDir: string;
  appVersion: string;
  log: (message: string) => void;
}

/**
 * Runs the Core in a utilityProcess and brokers ports (L01 §4.1, §5.4). Main never sits on the
 * data path: each renderer gets its own MessageChannel to the Core, handed again after every
 * restart. M0 does not implement crash-loop safe mode, ping/pong liveness or the blocked/failed
 * dialogs; a `fatal` from the Core stops restarts (state `failed`).
 */
export class CoreSupervisor {
  state: SupervisorState = 'idle';
  coreEpoch = 0;
  private child: UtilityProcess | undefined;
  private failures = 0;
  private readyAt = 0;
  private readyTimer: NodeJS.Timeout | undefined;
  private restartTimer: NodeJS.Timeout | undefined;
  private readonly clients = new Map<number, { contents: WebContents; clientId?: string }>();
  private stopped: Promise<void> | undefined;

  constructor(private readonly options: SupervisorOptions) {}

  start(): void {
    if (this.state === 'stopping' || this.state === 'stopped') return;
    this.state = 'starting';
    this.coreEpoch += 1;
    const epoch = this.coreEpoch;
    const env = { ...process.env };
    delete env['NODE_OPTIONS']; // flags such as --use-openssl-ca are rejected by Electron's Node
    const child = utilityProcess.fork(
      join(import.meta.dirname, 'core.js'),
      [
        '--flavour',
        'desktop',
        '--data-dir',
        this.options.dataDir,
        '--core-epoch',
        String(epoch),
        '--app-version',
        this.options.appVersion,
      ],
      { serviceName: 'Koda Core', stdio: 'pipe', env },
    );
    this.child = child;
    child.stdout?.on('data', (chunk: Buffer) => process.stdout.write(chunk));
    child.stderr?.on('data', (chunk: Buffer) => process.stderr.write(chunk));
    child.on('message', (message: unknown) => this.onMessage(child, message));
    child.on('exit', (code) => this.onExit(child, code));
    this.readyTimer = setTimeout(() => {
      this.options.log(`core did not report ready within ${READY_TIMEOUT_MS} ms`);
      child.kill();
    }, READY_TIMEOUT_MS);
  }

  /** A renderer asked for a port (on every load). Handed now, or when the Core is ready. */
  requestPort(contents: WebContents): void {
    if (!this.clients.has(contents.id)) {
      this.clients.set(contents.id, { contents });
      contents.once('destroyed', () => this.forget(contents.id));
    }
    if (this.state === 'running') this.handPort(contents.id);
  }

  /** The pid of the running Core (tests and diagnostics). */
  get pid(): number | undefined {
    return this.child?.pid;
  }

  /** Asks the Core to drain and exit; kills it after the deadline. Never restarts afterwards. */
  stop(): Promise<void> {
    if (this.stopped) return this.stopped;
    clearTimeout(this.restartTimer);
    const child = this.child;
    this.state = 'stopping';
    if (!child?.pid) {
      this.state = 'stopped';
      return (this.stopped = Promise.resolve());
    }
    this.stopped = new Promise<void>((resolve) => {
      const deadline = setTimeout(() => child.kill(), STOP_DEADLINE_MS);
      child.once('exit', () => {
        clearTimeout(deadline);
        this.state = 'stopped';
        resolve();
      });
      this.post(child, { type: 'prepareShutdown', reason: 'quit', deadlineMs: STOP_DEADLINE_MS });
    });
    return this.stopped;
  }

  private post(
    child: UtilityProcess,
    message: MainToCore,
    ports?: Electron.MessagePortMain[],
  ): void {
    child.postMessage(message, ports);
  }

  private onMessage(child: UtilityProcess, raw: unknown): void {
    if (child !== this.child) return;
    const parsed = CoreToMainSchema.safeParse(raw);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.type === 'fatal') {
      this.options.log(`core fatal: ${message.error.code}`);
      this.state = 'failed';
      return;
    }
    clearTimeout(this.readyTimer);
    this.state = 'running';
    this.readyAt = Date.now();
    this.options.log(`core ready epoch=${message.coreEpoch} in ${Math.round(message.bootMs)} ms`);
    for (const id of this.clients.keys()) this.handPort(id);
  }

  private onExit(child: UtilityProcess, code: number): void {
    if (child !== this.child) return;
    clearTimeout(this.readyTimer);
    this.child = undefined;
    if (this.state === 'stopping' || this.state === 'stopped' || this.state === 'failed') return;
    // The exit code does not tell a crash from a kill (spike S2): intent is tracked in `state`.
    if (this.state === 'running' && Date.now() - this.readyAt > STABLE_MS) this.failures = 0;
    const delay = BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length - 1)] ?? 30_000;
    this.failures += 1;
    this.state = 'backoff';
    this.options.log(`core exited (code ${code}); restarting in ${delay} ms`);
    this.restartTimer = setTimeout(() => this.start(), delay);
  }

  private handPort(id: number): void {
    const entry = this.clients.get(id);
    const child = this.child;
    if (!entry || !child || entry.contents.isDestroyed()) return;
    if (entry.clientId) this.post(child, { type: 'detachClient', clientId: entry.clientId });
    const clientId = randomUUID();
    entry.clientId = clientId;
    const { port1, port2 } = new MessageChannelMain();
    this.post(child, { type: 'attachClient', clientId, windowId: id, principal: 'local-desktop' }, [
      port1,
    ]);
    const meta: CorePortMessage = { type: CORE_PORT_CHANNEL, clientId, coreEpoch: this.coreEpoch };
    entry.contents.postMessage(CORE_PORT_CHANNEL, meta, [port2]);
  }

  private forget(id: number): void {
    const entry = this.clients.get(id);
    this.clients.delete(id);
    if (entry?.clientId && this.child) {
      this.post(this.child, { type: 'detachClient', clientId: entry.clientId });
    }
  }
}
