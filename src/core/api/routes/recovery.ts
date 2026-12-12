import { notImplemented, type Implementer } from './shared';

/**
 * Package N: `test.fakeModel.*` (L28 §5.6) over the host's fake-model hooks. A Core only gets the
 * hooks in a test build whose host injects a fake model (`CorePorts.testHooks`); otherwise the
 * procedures stay stubs.
 */
export interface FakeModelFacade {
  load(connectionId: string, script: unknown): { value: { turns: number }; changeSeq: number };
  calls(connectionId: string): { calls: Record<string, unknown>[] };
}

/**
 * Packages V and N (M3): the frozen `system.v1.listRuns` / `stopRuns` (V, merged into
 * `system.v1`) and the test hooks `test.*` (N: `fakeModel`; V: `crash`). The test hooks are served
 * only by a Core built with `__KODA_TEST_HOOKS__`; in every other build they stay these stubs, so
 * they answer `rpc.not_found` and are absent from capabilities (L28 §5.6).
 */
export function recoveryRoutes(os: Implementer, fakeModel?: FakeModelFacade) {
  const fm = __KODA_TEST_HOOKS__ ? fakeModel : undefined;
  return {
    v1: {
      listRuns: os.system.v1.listRuns.handler(notImplemented('system.v1.listRuns')),
      stopRuns: os.system.v1.stopRuns.handler(notImplemented('system.v1.stopRuns')),
    },
    test: {
      fakeModel: {
        load: os.test.fakeModel.load.handler(
          fm
            ? ({ input }) => fm.load(input.connectionId, input.script)
            : notImplemented('test.fakeModel.load'),
        ),
        calls: os.test.fakeModel.calls.handler(
          fm ? ({ input }) => fm.calls(input.connectionId) : notImplemented('test.fakeModel.calls'),
        ),
      },
      crash: os.test.crash.handler(notImplemented('test.crash')),
    },
  };
}
