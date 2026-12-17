import type { ForgeDeps, ForgeTarget } from './ports';
import { digest, fail, scope } from './protocol';

/** An accepted write may still be followed by a failed response parse or refresh.
 * Keep only a fingerprint until the enclosing command has verified its result. */
export class Receipts {
  private readonly keys = new Set<string>();
  constructor(
    private readonly d: ForgeDeps,
    private readonly target: ForgeTarget,
  ) {}
  private key(path: string, method: string, body: unknown) {
    return 'receipt:' + digest(scope(this.target), path, method, body);
  }
  pending(path: string, method: string, body: unknown) {
    const key = this.key(path, method, body);
    return this.d.db.conn
      .prepare("select fetched_at from forge_objects where repo_id=? and kind='job' and key=?")
      .pluck()
      .get(this.target.repoId, key);
  }
  begin(path: string, method: string, body: unknown) {
    const key = this.key(path, method, body);
    this.d.db.write(({ conn }) => {
      const result = conn
        .prepare(
          "insert or ignore into forge_objects(repo_id,kind,key,state,sort_at,payload_json,fetched_at) values(?,'job',?,'pending',0,'{}',?)",
        )
        .run(this.target.repoId, key, this.d.clock.now());
      if (!result.changes) fail('forge.unavailable');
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
  }
  async verify<T>(work: () => Promise<T>) {
    const result = await work();
    for (const key of this.keys) this.clear(key);
    return result;
  }
}
