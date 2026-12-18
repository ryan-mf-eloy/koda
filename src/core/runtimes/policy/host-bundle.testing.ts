import { expect, onTestFinished, vi } from 'vitest';
import type { Id } from '@koda/contracts/ids';
import { createEngineRuns } from '../../engine';
import { tempDir } from '../../kernel/testing';
import { createRuntimeInstalls } from '../install';
import { caller, fixture } from '../install/fixture';
import { registry } from '../install/registry';
import {
  createHostRuntimeAcceptance,
  createHostRuntimeDispatch,
  createRuntimePolicy,
  type PolicyFacts,
  type RunCaps,
} from './index';

type Seed = { agentId: Id<'agt'>; sessionId: Id<'ses'>; runId: Id<'run'> };
export async function runtimePeer(
  t: Parameters<typeof fixture>[0] & { close(): void },
  seed: () => Seed,
  mediation: 'handler' | 'none' | 'helper',
  isolated: boolean,
  version: number,
) {
  const kind = mediation === 'helper' ? 'claude-cli' : 'codex';
  const dir = tempDir();
  const { deps, secrets } = await fixture(t, dir, vi.fn());
  const identity = { ...seed(), hostId: t.ids.next('hst') };
  const { agentId, hostId } = identity;
  const directory = vi.fn((id: string) => '/host/runtimes/' + kind + '/' + id);
  const machine = {
    platform: 'linux',
    env: { HOME: '/host-private' },
    shell: '/bin/sh',
    executable: () => ({ path: '/host/bin/' + kind, stamp: 'verified' }),
    directory,
    remove: vi.fn(),
    scratch: () => ({ dir: '/host/scratch', close: vi.fn() }),
    probe: async () => ({ signedIn: true, account: 'fixture-account', models: 0, listing: [] }),
    run: async () => ({
      stdout: kind === 'claude-cli' ? '2.1.351 --permission-prompt-tool' : 'codex-cli 0.178.0',
      code: 0,
    }),
  };
  deps.spawner = { spawn: vi.fn() };
  deps.discovery = 'disabled';
  deps.remote = () => machine;
  deps.registry = structuredClone(registry);
  if (mediation !== 'helper') deps.registry.codex.mediation = mediation;
  deps.registry[kind].fullAccessAckVersion = version;
  const installs = createRuntimeInstalls(deps);
  onTestFinished(() => {
    installs.close();
    secrets.close();
    dir.cleanup();
    t.close();
    expect(deps.spawner.spawn).not.toHaveBeenCalled();
    expect(deps.terminals.spawnForSignIn).not.toHaveBeenCalled();
  });
  await installs.service.detect({ kind, hostId }, caller);
  await installs.service.setFlag({ kind, enabled: true, disclosureVersion: 1 }, caller);
  const {
    value: { credentialId },
  } = await installs.service.addLogin({ runtime: kind, hostId, isolated }, caller);
  const login = installs.facts(credentialId, hostId);
  const facts: PolicyFacts = {
    ...login,
    targetKey: hostId,
    agentId,
    mode: 'full-access',
    externalAcks: [],
  };
  const policy = createRuntimePolicy({
    ...deps,
    resolve: (target) => ({
      ...facts,
      targetKey: ('hostId' in target && target.hostId) || 'local',
    }),
    revoked: vi.fn(),
  });
  async function grant(target: Id<'hst'> | 'local' = hostId) {
    const { uncovered: rows = [] } = policy.view({
      ...facts,
      targetKey: target,
    }).fullAccess;
    const result = await policy.service.acknowledgeFullAccess(
      {
        target: target === 'local' ? { agentId } : { agentId, hostId: target },
        rows,
        ackVersion: facts.ackVersion,
      },
      caller,
    );
    return result.value.ackId;
  }
  const selected = {
    ...identity,
    credentialId,
    installation: login.installation,
    revision: login.revision,
  };
  const caps: RunCaps = {};
  const engine = createEngineRuns({
    ...t,
    events: deps.events,
    bootId: t.ids.ulid(),
    bus: deps.bus,
    agents: { get: vi.fn(), find: vi.fn() },
    settings: { globalLimit: () => 1 },
    killSwitch: { isEngaged: () => false },
    taint: { seed: vi.fn() },
    limits: { maxConcurrentRuns: () => 1 },
    readConversation: vi.fn(),
  });
  t.db.conn
    .prepare("update runs set host_id=?,runtime=?,permission_mode='full-access',status='queued'")
    .run(hostId, kind);
  return {
    t,
    identity,
    directory,
    credentialId,
    installs,
    facts,
    policy,
    grant,
    engine,
    caps,
    machine,
    rowMac: deps.rowMac,
    selected,
    select: () => selected,
    permissions: () => ({ mode: facts.mode, caps, externalAcks: facts.externalAcks }),
  };
}

type Peer = Awaited<ReturnType<typeof runtimePeer>>;
export function link(desktop: Peer, host: Peer) {
  const dispatch = createHostRuntimeDispatch(desktop);
  const accept = createHostRuntimeAcceptance({
    ...host,
    authorized: dispatch,
    db: host.t.db,
    permissions: () => ({ ...desktop.permissions(), caps: { ...desktop.caps, ...host.caps } }),
    admit(tx, target, mode) {
      const { runId, sessionId, agentId, hostId } = target;
      const result = tx.conn
        .prepare(
          `update runs set permission_mode=?,status='running' where id=? and session_id=?
         and agent_id=? and host_id=? and status='queued' and runtime=?`,
        )
        .run(mode, runId, sessionId, agentId, hostId, host.facts.runtime);
      return result.changes === 1;
    },
    log: host.engine.log,
  });
  const { runId, sessionId } = host.identity;
  const mirrorId = desktop.t.ids.next('ses');
  const conversationId = host.engine.log.conversationOf(sessionId);
  desktop.t.db.write(({ conn }) => {
    conn.prepare("update sessions set status='closed' where id=?").run(sessionId);
    conn
      .prepare(
        "insert into sessions (id,conversation_id,opened_reason,seed,host_id,mirror_of,sync_state,created_at) values(?,?,'new','empty',?,?,'live',0)",
      )
      .run(mirrorId, conversationId, host.identity.hostId, sessionId);
    conn
      .prepare('update conversations set active_session_id=? where id=?')
      .run(mirrorId, conversationId);
    conn.prepare('update runs set session_id=? where id=?').run(mirrorId, runId);
  });
  const issue = () => dispatch(runId);
  function runState() {
    return host.t.db.conn.prepare('select status,permission_mode from runs where id=?').get(runId);
  }
  function deliver(input: unknown = issue()) {
    return accept(runId, JSON.parse(JSON.stringify(input)));
  }
  function mirror() {
    const log = desktop.engine.log;
    const page = host.engine.log.read(sessionId, log.lastSeq(mirrorId), 500);
    desktop.t.db.write((tx) => {
      for (const event of page) {
        expect(event.principal).toBe('system');
        expect(event.runId).toBe(runId);
        log.append(tx, mirrorId, {
          type: event.type,
          payload: event.payload,
          runId,
          principal: 'system',
        });
      }
    });
    return page.length;
  }
  return { issue, deliver, mirror, mirrorId, runState };
}
