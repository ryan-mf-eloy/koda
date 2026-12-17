import { KodaError, isKodaError, type CancelTimer } from '../../kernel';
import type { ExternalStart, ExternalKind, ExternalTurn, RuntimeHandle } from '../ports';
import type { AdapterDeps } from './ports';
import { Process, check } from './process';
import { Turn } from './turn';

export class Session {
  readonly handle: RuntimeHandle;
  private opening?: Promise<void> | undefined;
  externalId: string | null;
  process: Process | undefined;
  turn: Turn | undefined;
  last: Turn | undefined;
  idle: number | null = null;
  private timer: CancelTimer = () => {};
  private disposed = false;
  private pending = false;
  constructor(
    readonly start: ExternalStart,
    readonly kind: ExternalKind,
    private deps: AdapterDeps,
    private reserve: () => Promise<void>,
    private shot = false,
  ) {
    const identity = () => this.externalId;
    this.handle = Object.freeze({
      sessionId: start.sessionId,
      agentId: start.agentId,
      get externalId() {
        return identity();
      },
    });
    this.externalId = start.resumeExternalId ?? null;
  }
  private rest() {
    this.idle = this.deps.clock.now();
    this.timer = this.deps.clock.setTimer(this.deps.limits().idleProcessMinutes * 60000, () => {
      void this.evict();
    });
  }
  async evict() {
    this.timer();
    this.idle = null;
    await this.process?.stop();
  }
  async dispose() {
    this.disposed = true;
    this.turn?.cancel();
    await this.evict();
    await this.opening?.catch(() => {});
  }
  private async authorized() {
    const start = this.externalId
      ? { ...this.start, resumeExternalId: this.externalId }
      : this.start;
    const launch = await this.deps.launch(this.kind, this.start);
    if (this.disposed) throw new KodaError('runtime.killed');
    check(start, launch, this.kind, this.shot);
    if (this.process && this.process.launch.revision !== launch.revision)
      throw new KodaError('runtime.ack_stale');
    return { start, launch };
  }
  open() {
    this.opening ??= this.boot().finally(() => {
      this.opening = undefined;
    });
    return this.opening;
  }
  private async boot() {
    if (this.process) return;
    await this.reserve();
    const { start, launch } = await this.authorized();
    const proc: Process = new Process(
      this.deps,
      this.kind,
      this.start,
      start,
      { ...launch },
      this.shot,
      () => (this.process === proc ? this.turn : undefined),
      (reason, error) => {
        if (this.process !== proc || !this.turn) return;
        proc.acknowledged();
        const turn = this.turn;
        this.turn = undefined;
        void turn.finish(reason, error);
        if (!error && !this.disposed) this.rest();
      },
      () => {
        if (this.process === proc) {
          this.process = undefined;
          this.timer();
          this.idle = null;
        }
      },
    );
    this.process = proc;
    try {
      await proc.open();
      if (this.disposed || !proc.protocol || this.process !== proc)
        throw new KodaError('runtime.process_exited');
      this.externalId = proc.protocol.id;
      this.rest();
    } catch (e) {
      await proc.stop();
      this.process = undefined;
      throw isKodaError(e) ? e : new KodaError('runtime.protocol_error');
    }
  }
  interrupt() {
    if (!this.turn || this.turn.interrupted) return;
    this.turn.cancel();
    this.process?.interrupt();
  }
  async send(input: ExternalTurn) {
    if (this.turn || this.pending) throw new KodaError('agent.busy');
    this.pending = true;
    this.timer();
    this.idle = null;
    try {
      await this.open();
      this.timer();
      this.idle = null;
      await this.authorized();
      const proc = this.process;
      if (!proc?.protocol || !proc.proc || input.signal.aborted)
        throw new KodaError('runtime.killed');
      this.turn = this.last = new Turn(
        this.deps,
        this.kind,
        this.start,
        input,
        proc.proc.pid,
        () => this.interrupt(),
        this.shot,
      );
      await proc.protocol.send(input.message);
    } catch (e) {
      await this.evict();
      throw isKodaError(e) ? e : new KodaError('runtime.protocol_error');
    } finally {
      this.pending = false;
    }
  }
  async steer(input: ExternalTurn) {
    const { launch } = await this.authorized();
    if (!this.turn || this.turn.interrupted || !this.process?.protocol?.steer || !launch.steer)
      return 'queued' as const;
    await this.process.protocol.steer(input.message);
    return 'injected' as const;
  }
  async compact() {
    await this.authorized();
    if (this.turn || !this.process?.protocol?.compact) return 'unsupported' as const;
    await this.process.protocol.compact();
    return 'started' as const;
  }
}
