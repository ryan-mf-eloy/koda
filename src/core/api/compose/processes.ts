import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import type { ChangeFeed, JsonValue } from '../../db';
import { parseEventPayload } from '@koda/contracts/events';
import type { GuardrailsState } from '@koda/contracts/entities/guardrails';
import {
  createDialer,
  createEgressProxy,
  randomToken,
  type EgressEvents,
  type EgressPolicy,
  type EgressProxy,
} from '../../egress-proxy';
import { KodaError } from '../../kernel';
import { createProcesses, type ProcessesModule } from '../../processes';
import {
  createSandbox,
  createSrtBackend,
  createUnsandboxedTargets,
  type CoveredWriter,
  type LocalSandbox,
  type UnsandboxedTargets,
} from '../../sandbox';
import { isListedEnvName, isNeverPassed, type VaultInfo } from '../../secrets';
import type { SandboxFacade } from '../routes/guardrails';
import type { Kernel } from './types';

export interface ProcessesArea {
  processes: ProcessesModule;
  sandbox: LocalSandbox;
  egress: EgressProxy;
  targets: UnsandboxedTargets;
  /** Stops the egress proxy and the library's bridges (`closeModules`). */
  close(): Promise<void>;
}

/**
 * Step 4 of the M3 breakdown §2.5 (package P, L06 §2.6, L09 §5.10, §5.11): the process spawner and
 * registry, the sandbox (attached to the spawner as its confiner) and the egress proxy.
 *
 * Until the packages behind them land, the consumed ports fail closed: G's egress policy refuses
 * every host (`not_allowed`), A's `egress` approval is not raised, G's denylist is empty (home and
 * the data dirs are denied wholesale either way), and M's covered write refuses to widen.
 */
export function buildProcesses(k: Kernel, deps: { vault: VaultInfo }): ProcessesArea {
  const platform = k.ports.runtime.platform as NodeJS.Platform;
  const logger = k.logger.child({ module: 'processes' });
  const processes = createProcesses({
    db: k.db,
    clock: k.clock,
    ids: k.ids,
    logger,
    bootId: k.facts.bootId,
    platform,
    envPolicy: { isAllowedName: (name) => isListedEnvName(name) && !isNeverPassed(name) },
  });
  const sandbox = createSandbox({
    platform,
    probe: processes.probe,
    backend: createSrtBackend(),
    logger: k.logger.child({ module: 'sandbox' }),
    context: () => ({ home: homedir(), dataDirs: [k.opened.layout.root], denylist: [] }),
    listDir: (path) => {
      try {
        return readdirSync(path);
      } catch {
        return [];
      }
    },
    osRelease: () => {
      try {
        return readFileSync('/etc/os-release', 'utf8');
      } catch {
        return null;
      }
    },
  });
  processes.setConfiner(sandbox);
  const egress = createEgressProxy({
    policy: denyAll,
    approvals: { raise: () => undefined },
    events: egressEvents(k),
    dialer: createDialer(),
    token: randomToken,
    logger: k.logger.child({ module: 'egress-proxy' }),
  });
  const targets = createUnsandboxedTargets({
    db: k.db,
    clock: k.clock,
    platform,
    sandbox,
    hosts: { status: () => null },
    covered: coveredWriter(k, deps.vault),
    feed: k.feed,
  });
  // The probe spawns two short-lived binaries; safe mode starts no background work (L01 §5.3).
  if (!k.config.safeMode) void sandbox.probe();
  return { processes, sandbox, egress, targets, close: () => egress.close() };
}

/** G's policy until it lands: every host is refused, never allowed by default (R109). */
const denyAll: EgressPolicy = {
  decide: () => ({ allow: false, reason: 'not_allowed', hostClass: 'write-capable' }),
};

/** The stored `egress.blocked` event (L09 §3.4), host only. */
export function egressEvents(k: Pick<Kernel, 'db' | 'events'>): EgressEvents {
  return {
    blocked(payload) {
      const parsed = parseEventPayload('egress.blocked', payload);
      if (!parsed.success) throw new KodaError('core.internal', { detail: 'bad egress.blocked' });
      k.db.write((tx) =>
        k.events.append(tx, {
          name: 'egress.blocked',
          principal: 'system',
          payload: parsed.data as Record<string, JsonValue>,
          entityKind: 'run',
          entityId: payload.runId,
        }),
      );
    },
  };
}

/**
 * M's covered write (L03 §5.14) as the sandbox consumes it. Widening goes through the vault's
 * `prepareCovered`, which refuses until M lands; narrowing applies at once.
 */
function coveredWriter(k: Kernel, vault: VaultInfo): CoveredWriter {
  return {
    async widen(change) {
      if (vault.state() !== 'unlocked') throw new KodaError('vault.locked');
      await vault.prepareCovered([change]);
    },
    narrow(_change, apply) {
      k.db.write(apply);
      return Promise.resolve();
    },
  };
}

/**
 * `guardrails.setAllowUnsandboxed` (L09 §5.10): the write, then G's state (whose `sandbox` rows are
 * `targets.rows()`) and the change seq of the write. Built once G offers its state reader.
 */
export function sandboxFacade(deps: {
  feed: Pick<ChangeFeed, 'head'>;
  targets: UnsandboxedTargets;
  state: () => GuardrailsState;
}): SandboxFacade {
  return {
    async setAllowUnsandboxed(input, context) {
      await deps.targets.set(
        {
          value: input.value,
          ...(input.acknowledge === undefined ? {} : { acknowledge: input.acknowledge }),
          ...(input.hostId === undefined ? {} : { hostId: input.hostId }),
        },
        context.principal,
      );
      return { value: deps.state(), changeSeq: deps.feed.head() };
    },
  };
}
