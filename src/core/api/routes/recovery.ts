import { notImplemented, type Implementer } from './shared';

/**
 * Packages V and N (M3): the frozen `system.v1.listRuns` / `stopRuns` (V, merged into
 * `system.v1`) and the test hooks `test.*` (N: `fakeModel`; V: `crash`). The test hooks are served
 * only by a Core built with `__KODA_TEST_HOOKS__`; in every other build they stay these stubs, so
 * they answer `rpc.not_found` and are absent from capabilities (L28 §5.6).
 */
export function recoveryRoutes(os: Implementer) {
  return {
    v1: {
      listRuns: os.system.v1.listRuns.handler(notImplemented('system.v1.listRuns')),
      stopRuns: os.system.v1.stopRuns.handler(notImplemented('system.v1.stopRuns')),
    },
    test: {
      fakeModel: {
        load: os.test.fakeModel.load.handler(notImplemented('test.fakeModel.load')),
        calls: os.test.fakeModel.calls.handler(notImplemented('test.fakeModel.calls')),
      },
      crash: os.test.crash.handler(notImplemented('test.crash')),
    },
  };
}
