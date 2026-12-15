import { oc } from '@orpc/contract';
import * as z from 'zod';
import type { ProcedureMeta } from '../procedure-meta';
import { idSchema } from '../schemas/ids';
import { OkSchema, commandInput, commandResult } from './common';

/**
 * `test.*` (L28 §5.6): served only by a Core built with `__KODA_TEST_HOOKS__` (`--mode test`); a
 * release Core keeps them as `notImplemented` stubs, so they answer `rpc.not_found` and are absent
 * from its capabilities. The script itself is validated by `test/fake-model/script-loader.ts`
 * (strict mode of L28 AC 5; `when.system` as a RegExp is refused over RPC, Q13).
 */

const ConnectionId = idSchema('prv');

/** `test.fakeModel.load` — errors: `rpc.invalid_input` (a script the loader refuses). */
export const fakeModelLoad = oc
  .input(commandInput({ connectionId: ConnectionId, script: z.unknown() }))
  .output(commandResult(z.object({ turns: z.number().int().min(0) })));

/** `test.fakeModel.calls` — the requests the fake model recorded, oldest first. */
export const fakeModelCalls = oc
  .input(z.strictObject({ connectionId: ConnectionId }))
  .output(z.object({ calls: z.array(z.record(z.string(), z.unknown())).max(1_000) }));

/** `test.crash` — kills the named process (L06 AC 40, L28 §5.6). */
export const crash = oc
  .input(commandInput({ process: z.enum(['core', 'renderer', 'driver']) }))
  .output(commandResult(OkSchema));

export const testHooksContract = {
  test: { fakeModel: { load: fakeModelLoad, calls: fakeModelCalls }, crash },
};

const SINCE = '0.4';

export const testHooksMeta = {
  'test.fakeModel.load': {
    kind: 'command',
    access: 'local-only',
    since: SINCE,
    maxInputBytes: 1_048_576,
  },
  'test.fakeModel.calls': { kind: 'query', access: 'local-only', since: SINCE },
  'test.crash': { kind: 'command', access: 'local-only', since: SINCE },
} as const satisfies Record<string, ProcedureMeta>;
