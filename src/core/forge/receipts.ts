import type { ForgeDeps, ForgeTarget } from './ports';
import { digest, fail, scope } from './protocol';

/** Time for a provider to finish, and to list, a request whose answer was lost. */
export const settlingMs = 120000;

/** Within this time the same request is the user trying again. Later it is a new one. */
export const repeatMs = 3600000;

export interface Write {
  path: string;
  method: string;
  body?: unknown;
}
/** What the provider shows now: the write took effect, it did not, or nobody can tell. */
export type Effect = 'done' | 'absent' | 'unclear';

/**
 * `once`: one effect for each object, such as a merge or a new pull.
 * `set`: one absolute state. It can be sent again as soon as the state has been read.
 * `event`: each request adds something, such as a comment or a run.
 */
export type Kind = 'once' | 'set' | 'event';

/** An accepted write may still be followed by a failed response parse or refresh.
 * Keep only a fingerprint until the enclosing command has verified its result. */
export class Receipts {
  private readonly keys = new Set<string>();
  private recovering = false;
  get uncertain() {
    return this.keys.size > 0 || this.recovering;
  }
  constructor(
    private readonly d: ForgeDeps,
    private readonly target: ForgeTarget,
  ) {}
  private key(path: string, method: string, body: unknown) {
    return 'receipt:' + digest(scope(this.target), path, method, body);
  }
  private peek(path: string, method: string, body: unknown) {
    const found = this.d.db.conn
      .prepare("select fetched_at from forge_objects where repo_id=? and kind='job' and key=?")
      .pluck()
      .get(this.target.repoId, this.key(path, method, body));
    return typeof found === 'number' ? found : null;
  }
  begin(path: string, method: string, body: unknown) {
    const key = this.key(path, method, body);
    this.d.db.write(({ conn }) => {
      const result = conn
        .prepare(
          "insert or ignore into forge_objects(repo_id,kind,key,state,sort_at,payload_json,fetched_at) values(?,'job',?,'pending',0,'{}',?)",
        )
        .run(this.target.repoId, key, this.d.clock.now());
      if (!result.changes) {
        this.recovering = true;
        fail('run.outcome_unknown');
      }
    });
    this.keys.add(key);
    return () => this.clear(key);
  }
  private clear(key: string) {
    this.d.db.write(({ conn }) =>
      conn
        .prepare("delete from forge_objects where repo_id=? and kind='job' and key=?")
        .run(this.target.repoId, key),
    );
    this.keys.delete(key);
  }
  confirm(path: string, method: string, body: unknown) {
    this.clear(this.key(path, method, body));
    this.recovering = false;
  }
  /**
   * Answers an earlier copy of this write whose reply was lost (L20 §5.8). True: it took effect, do
   * not send it again. False: nothing is pending, so it may be sent.
   */
  async settle(
    writes: Write | Write[],
    read: (since: number) => Effect | Promise<Effect>,
    kind: Kind = 'once',
  ) {
    const list = [writes].flat();
    const open = list.filter(({ path, method, body }) => this.peek(path, method, body) !== null);
    if (!open.length) return false;
    this.recovering = true;
    const times = open.map(({ path, method, body }) => this.peek(path, method, body) ?? 0);
    // Provider timestamps can have a precision of one second.
    const effect = await read(Math.floor(Math.min(...times) / 1000) * 1000);
    const age = this.d.clock.now() - Math.max(...times);
    const settled = kind === 'set' || age >= settlingMs;
    const renewed = kind === 'event' && age >= repeatMs;
    if ((effect === 'unclear' && !renewed) || (effect === 'absent' && !settled))
      fail('run.outcome_unknown');
    this.recovering = false;
    const done = effect === 'done' && !renewed;
    for (const { path, method, body } of open) {
      // A confirmed effect stays recorded until the enclosing command has finished with it.
      if (done) this.keys.add(this.key(path, method, body));
      else this.confirm(path, method, body);
    }
    return done;
  }
  async verify<T>(work: () => Promise<T>) {
    const result = await work();
    for (const key of this.keys) this.clear(key);
    return result;
  }
}
