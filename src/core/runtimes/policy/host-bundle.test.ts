import { expect, it } from 'vitest';
import { migratedTestDb, seedToolRun } from '../../db/testing';
import { KodaError } from '../../kernel';
import { caller } from '../install/fixture';
import { runtimePeer, link } from './host-bundle.testing';

const kind = 'codex';
function peer(mediation: 'handler' | 'none' | 'helper' = 'handler', isolated = true, version = 1) {
  const t = migratedTestDb();
  return runtimePeer(t, () => seedToolRun(t), mediation, isolated, version);
}

it('L05 §2.5 keeps the signed N when the desktop now expects A for the host', async () => {
  const p = await peer();
  p.facts.mediation = 'none';
  const ackId = await p.grant();
  p.facts.mediation = 'handler';
  const decision = p.policy.dispatch(p.facts);
  expect(decision.mode).toBe('full-access');
  expect(decision.ackId).toBe(ackId);
  expect(decision.view.fullAccess.unenforced).toContainEqual(
    expect.objectContaining({ guardrail: 'taint', level: 'A' }),
  );
  expect(decision).toMatchObject({
    ackRows: expect.arrayContaining([{ key: 'taint', letter: 'N' }]),
  });
});

it('L05 AC 30 scopes the bundle to the host login and grants full access only with the host grant', async () => {
  const desktop = await peer(),
    host = await peer();
  const { issue, deliver } = link(desktop, host);
  const {
    credentialId,
    identity: { sessionId },
  } = desktop;
  await desktop.grant('local');
  const local = desktop.policy.dispatch({ ...desktop.facts, targetKey: 'local' });
  expect(local.mode).toBe('full-access');
  expect(local).not.toHaveProperty('ackRows');
  await host.grant();
  const runtime = {
    kind,
    credentialId,
    configDir: '/host/runtimes/codex/' + credentialId,
    permissionMode: 'auto-edit',
  };
  expect(issue().runtime).toStrictEqual(runtime);
  const ackId = await desktop.grant();
  const bundle = issue();
  const rows = desktop.policy
    .view(desktop.facts)
    .fullAccess.unenforced.map(({ guardrail: key, level: letter }) => ({ key, letter }));
  expect(bundle).toStrictEqual({
    ...desktop.identity,
    installation: kind,
    ackVersion: 1,
    runtime: {
      ...runtime,
      permissionMode: 'full-access',
      fullAccessAckId: ackId,
      ackRows: rows.sort((a, b) => a.key.localeCompare(b.key)),
    },
  });
  expect(deliver(bundle)).toMatchObject({ mode: 'full-access', ackId });
  expect(host.engine.log.lastSeq(sessionId)).toBe(0);
});

it('L05 AC 30 rejects an in-flight grant after revocation and starts a fresh dispatch at auto-edit', async () => {
  const desktop = await peer(),
    host = await peer();
  const { issue, deliver } = link(desktop, host);
  await desktop.grant();
  const bundle = issue();
  await desktop.policy.service.revokeFullAccess(
    { runtime: kind, hostId: desktop.identity.hostId },
    caller,
  );
  expect(() => deliver(bundle)).toThrow(/runtime.ack_stale/);
  expect(deliver().mode).toBe('auto-edit');
});

it('L05 AC 30, L06 §3.4 caps A to plan when mediation is lost and replays the notice in the mirror', async () => {
  const desktop = await peer(),
    host = await peer('none');
  const { issue, deliver, mirror, mirrorId, runState } = link(desktop, host);
  await desktop.grant();
  await host.grant();
  const { sessionId, hostId, runId } = host.identity;
  expect(issue().runtime.ackRows).toContainEqual({ key: 'taint', letter: 'A' });
  host.t.db.setBeforeCommit(() => {
    throw new KodaError('db.conflict');
  });
  try {
    expect(() => deliver()).toThrow(/db.conflict/);
  } finally {
    host.t.db.setBeforeCommit(undefined);
  }
  expect(host.engine.log.lastSeq(sessionId)).toBe(0);
  expect(runState()).toEqual({ status: 'queued', permission_mode: 'full-access' });
  expect(deliver()).toMatchObject({
    mode: 'plan',
    ackId: null,
    notEnforced: [],
    view: { fullAccess: { uncovered: [{ key: 'taint', letter: 'N' }] } },
  });
  expect(() => deliver()).toThrow(/db.conflict/);
  expect(runState()).toEqual({ status: 'running', permission_mode: 'plan' });
  const expected = {
    type: 'runtime.full_access_capped',
    v: 1,
    seq: 1,
    runId,
    payload: {
      runId,
      runtime: kind,
      targetKey: hostId,
      unenforced: ['approval', 'scope', 'denylist', 'koda_sandbox', 'taint'],
    },
  };
  expect(host.engine.log.read(sessionId, 0, 2)).toMatchObject([expected]);
  expect(mirror()).toBe(1);
  expect(mirror()).toBe(0);
  const stream = desktop.engine.service.events({
    conversationId: desktop.engine.log.conversationOf(mirrorId),
    after: { sessionId: mirrorId, seq: 0 },
    signal: new AbortController().signal,
  });
  try {
    expect((await stream.next()).value).toMatchObject({ ...expected, sessionId: mirrorId });
  } finally {
    await stream.return(undefined);
  }
});

it('L05 AC 30 honors stronger signed N after improved host mediation on a different machine', async () => {
  const desktop = await peer('none'),
    host = await peer();
  await desktop.grant();
  const { issue, deliver } = link(desktop, host);
  expect(host.facts.mediation).toBe('handler');
  expect(issue().runtime.ackRows).toContainEqual({ key: 'taint', letter: 'N' });
  expect(deliver().mode).toBe('full-access');
  expect(host.engine.log.lastSeq(host.identity.sessionId)).toBe(0);
});

it('L05 AC 30 keeps host system login null and rejects an isolated login on the receiving side', async () => {
  const desktop = await peer('handler', false);
  const host = await peer('handler', false);
  const { issue, deliver } = link(desktop, host);
  expect(issue().runtime.configDir).toBeNull();
  expect(deliver().mode).toBe('auto-edit');
  expect(desktop.directory).not.toHaveBeenCalled();
  expect(host.directory).not.toHaveBeenCalled();
  const isolated = await peer(),
    otherDesktop = await peer('handler', false);
  const other = link(otherDesktop, isolated);
  expect(() => other.deliver()).toThrow(/runtime.blocked_by_policy/);
});

it('L05 AC 30 caps for the host pin even if the rows still match', async () => {
  const desktop = await peer(),
    host = await peer('handler', true, 2);
  const { issue, deliver } = link(desktop, host);
  await desktop.grant();
  expect(issue().runtime.permissionMode).toBe('full-access');
  expect(deliver().mode).toBe('auto-edit');
  expect(host.engine.log.read(host.identity.sessionId, 0, 2)).toMatchObject([
    { type: 'runtime.full_access_capped' },
  ]);
});

it('L05 AC 30 reads the fresh helper probe after selection and narrows before the host starts', async () => {
  const desktop = await peer('helper'),
    host = await peer('helper');
  const { issue, deliver } = link(desktop, host);
  await desktop.grant();
  const request = issue();
  expect(request.runtime.permissionMode).toBe('full-access');
  expect(host.facts.mediation).toBe('helper');
  host.machine.run = async () => ({ stdout: '2.1.351', code: 0 });
  await host.installs.service.detect({ kind: 'claude-cli', hostId: host.identity.hostId }, caller);
  expect(deliver(request)).toMatchObject({ mode: 'plan', view: { guarantee: 'minimal' } });
  expect(host.engine.log.read(host.identity.sessionId, 0, 2)).toMatchObject([
    { type: 'runtime.full_access_capped', payload: { runtime: 'claude-cli' } },
  ]);
});
