import { implement, isProcedure, traverseContractProcedures, type AnyRouter } from '@orpc/server';
import { contract, meta, procedureMeta, type ProcedurePath } from '@koda/contracts/rpc';
import { KodaError } from '../../kernel';
import type { RpcContext } from '../context';

/**
 * What every routes file shares: the contract implementer `os` and the stub handler. Each
 * `routes/<module>.ts` returns its namespaces' handlers; `router.ts` only assembles them.
 */
export function createImplementer() {
  return implement(contract).$context<RpcContext>();
}

export type Implementer = ReturnType<typeof createImplementer>;

/** A value or a promise of it: facades may answer synchronously (SQLite) or not. */
export type MaybePromise<T> = T | Promise<T>;

const STUBS = new WeakSet<object>();

/**
 * The handler of a procedure whose module has not landed yet: fails with the catalogued
 * `rpc.not_found`. A stub is not advertised in `capabilities` (`servedProcedures`). Replace
 * `notImplemented('<path>')` with the real handler in the module's routes file.
 */
export function notImplemented(path: ProcedurePath): () => never {
  const handler = (): never => {
    throw new KodaError('rpc.not_found', { detail: `${path} is not implemented yet` });
  };
  STUBS.add(handler);
  return handler;
}

/** Paths of `router` whose handler is real (not `notImplemented`), in router order. */
export function servedProcedures(router: AnyRouter): ProcedurePath[] {
  const served: ProcedurePath[] = [];
  traverseContractProcedures({ router, path: [] }, ({ contract: procedure, path }) => {
    if (!isProcedure(procedure) || STUBS.has(procedure['~orpc'].handler)) return;
    const name = path.join('.');
    if (procedureMeta(name)) served.push(name as ProcedurePath);
  });
  return served;
}

/** `capabilities` of `system.hello` (L01 §3.3): `<path>@<since>` of every served procedure. */
export function capabilitiesOf(served: readonly ProcedurePath[]): string[] {
  return served.map((path) => `${path}@${meta[path].since}`);
}
