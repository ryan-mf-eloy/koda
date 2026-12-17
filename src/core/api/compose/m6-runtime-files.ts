import { KodaError } from '../../kernel';
import type { SkillLease, SkillsModule } from '../../skills';
import { createKeyedMutex } from '../../storage';
import {
  fileAuthority,
  refused,
  type RuntimeFileRequest,
  type RuntimeFilesDeps,
} from './m6-runtime-files-scope';
import { observeTurn } from './m6-runtime-files-journal';
import { cliSkills, watchSkills, type Reader } from './m6-runtime-files-skills';
import type { Kernel } from './types';

export function buildRuntimeFiles(k: Kernel, d: RuntimeFilesDeps, skills: () => SkillsModule) {
  const readers = new Map<string, Reader>();
  const mutex = createKeyedMutex();
  const authority = fileAuthority(k, d);
  const cli = cliSkills(k, d, authority, readers);
  let closing = false;
  let off: (() => void) | undefined;
  let recovery = Promise.resolve();

  function lease(input: RuntimeFileRequest) {
    const { sessionId, agentId, cwd, workspace } = input;
    if (closing || readers.has(sessionId)) refused();
    const scope = authority.acquire(input);
    let skill: SkillLease | undefined;
    let stopWatching: (() => void) | undefined;
    let current: string | undefined;
    let finish: (() => Promise<void>) | undefined;
    let released: Promise<void> | undefined;
    const reader: Reader = {
      input,
      warned: false,
      live: () => skill !== undefined,
      valid: () => scope.valid(current),
      release,
    };
    const valid = () => !closing && !released && reader.valid();
    const check = (signal: AbortSignal) => {
      if (signal.aborted) throw new KodaError('rpc.cancelled');
      if (!valid()) refused();
    };
    async function refresh() {
      if (skill && reader.valid()) await skill.beforeTurn();
    }
    async function before(runId: string, signal: AbortSignal) {
      check(signal);
      if (current) refused();
      scope.bind(runId);
      current = runId;
      reader.warned = false;
      if (skill) await skill.beforeTurn();
      else {
        skill = await skills().materialize(agentId, sessionId);
        if (authority.generated(skill.root))
          stopWatching = watchSkills(k, reader, skill, () => mutex.run(sessionId, refresh));
      }
      check(signal);
      finish = await observeTurn(k, d, input, scope, runId);
      check(signal);
    }
    async function after(runId: string) {
      if (current !== runId) return;
      try {
        await refresh().finally(() => finish?.());
      } finally {
        finish = undefined;
        current = undefined;
      }
    }
    function release() {
      return (released ??= mutex.run(sessionId, async () => {
        stopWatching?.();
        try {
          if (current) await after(current);
        } finally {
          try {
            await skill?.release();
          } finally {
            skill = undefined;
            readers.delete(sessionId);
          }
        }
      }));
    }
    readers.set(sessionId, reader);
    return {
      outputDir: scope.outputDir,
      cwd,
      workspace,
      valid,
      release,
      beforeTurn: (runId: string, signal: AbortSignal) =>
        mutex.run(sessionId, () => before(runId, signal)),
      afterTurn: (runId: string) => mutex.run(sessionId, () => after(runId)),
    };
  }

  function resume() {
    const load = d.secrets.rowMac.unlockLoad();
    recovery = recovery
      .then(async () => {
        await load;
        if (
          !closing &&
          load === d.secrets.rowMac.unlockLoad() &&
          d.secrets.vault.state() === 'unlocked'
        )
          await skills().recoverCheckouts();
      })
      .catch(() => k.logger.warn('Skill checkout recovery deferred.'));
  }
  return {
    cli,
    lease,
    recovered: () => recovery,
    start() {
      off ??= d.secrets.vault.onUnlocked(resume);
    },
    async close() {
      closing = true;
      off?.();
      await recovery;
      const result = await Promise.allSettled(
        [...readers.values()].map((entry) => entry.release()),
      );
      if (result.some((r) => r.status === 'rejected'))
        k.logger.warn('Runtime file cleanup deferred.');
    },
  };
}
