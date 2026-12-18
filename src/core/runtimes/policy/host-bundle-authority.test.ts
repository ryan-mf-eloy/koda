import { expect, it } from 'vitest';
import { migratedTestDb, seedToolRun } from '../../db/testing';
import { caller } from '../install/fixture';
import { runtimePeer, link } from './host-bundle.testing';
import { createHostRuntimeDispatch } from './index';

const kind = 'codex';
function peer() {
  const t = migratedTestDb();
  return runtimePeer(t, () => seedToolRun(t), 'handler', true, 1);
}

it('L05 AC 30 rejects extra fields, invalid scopes, different runs, grant substitution and edited letters', async () => {
  const desktop = await peer(),
    host = await peer();
  const { issue, deliver } = link(desktop, host);
  await desktop.grant();
  const b = issue(),
    r = b.runtime;
  const rows = r.ackRows ?? [];
  expect(rows.length).toBeGreaterThan(1);
  const ids = desktop.t.ids;
  for (const change of [
    { hostId: 'hst_local' },
    { subject: 'untrusted' },
    { runtime: { ...r, env: { HOME: '/desktop' } } },
    { runtime: { ...r, ackRows: [...rows, rows[0]] } },
    { runtime: { ...r, ackRows: [{ ...rows[0], extra: true }, ...rows.slice(1)] } },
    { runtime: { ...r, ackRows: [{ key: 'unknown', letter: 'N' }] } },
    { runtime: { ...r, ackRows: undefined } },
    { runtime: { ...r, fullAccessAckId: undefined } },
    { runtime: { ...r, permissionMode: 'plan' } },
  ])
    expect(() => deliver({ ...b, ...change })).toThrow(/runtime.protocol_error/);
  for (const change of [
    { hostId: ids.next('hst') },
    { agentId: ids.next('agt') },
    { sessionId: ids.next('ses') },
    { runId: ids.next('run') },
    { installation: 'grok' },
    { ackVersion: 2 },
    { runtime: { ...r, kind: 'copilot' } },
    { runtime: { ...r, configDir: '/desktop/profile' } },
    { runtime: { ...r, credentialId: ids.next('crd') } },
    { runtime: { ...r, fullAccessAckId: ids.next('fac') } },
    { runtime: { ...r, ackRows: rows.slice(1) } },
    { runtime: { ...r, ackRows: rows.map((row) => ({ ...row, letter: 'N' })) } },
  ])
    expect(() => deliver({ ...b, ...change })).toThrow(/runtime.ack_stale/);
  host.selected.agentId = ids.next('agt');
  expect(() => deliver()).toThrow(/runtime.blocked_by_policy/);
  expect(host.engine.log.lastSeq(host.identity.sessionId)).toBe(0);
});

it.each(['desktop', 'host'] as const)(
  'L05 AC 30 rechecks directory, login and account rotation on %s before use',
  async (side) => {
    const desktop = await peer(),
      host = await peer();
    const { issue, deliver } = link(desktop, host);
    const p = side === 'desktop' ? desktop : host;
    await desktop.grant();
    const b = issue();
    p.directory.mockReturnValueOnce('/other/profile');
    expect(() => deliver(b)).toThrow(/runtime.blocked_by_policy/);
    p.machine.probe = async () => ({ signedIn: true, account: 'rotated', models: 0, listing: [] });
    await p.installs.service.probe({ credentialId: p.credentialId }, caller);
    expect(() => deliver(b)).toThrow(/runtime.blocked_by_policy/);
    p.installs.expired(p.credentialId);
    expect(() => deliver(b)).toThrow(/provider.cli_signed_out/);
    expect(host.engine.log.lastSeq(host.identity.sessionId)).toBe(0);
  },
);

it('L05 AC 30 preserves lower caps and refuses a disabled receiver or stale desktop grant', async () => {
  const desktop = await peer(),
    host = await peer();
  const { issue, deliver } = link(desktop, host);
  await desktop.grant();
  const b = issue();
  desktop.caps.unattended = true;
  expect(issue().runtime).not.toHaveProperty('ackRows');
  expect(issue().runtime.permissionMode).toBe('ask');
  desktop.caps.unattended = false;
  host.caps.tainted = true;
  expect(deliver().mode).toBe('ask');
  expect(host.engine.log.lastSeq(host.identity.sessionId)).toBe(0);
  await host.installs.service.setFlag({ kind, enabled: false }, caller);
  expect(() => deliver(b)).toThrow(/runtime.disclosure_required/);
  expect(desktop.rowMac.reader.capAtAsk()).toBe(false);
  desktop.t.db.conn.exec("update runtime_full_access_acks set mac='unsigned'");
  const narrowed = issue().runtime;
  expect(desktop.rowMac.reader.capAtAsk()).toBe(true);
  expect(narrowed.permissionMode).toBe('ask');
  expect(narrowed).not.toHaveProperty('fullAccessAckId');
  expect(() => deliver(b)).toThrow(/runtime.ack_stale/);
});

it('L05 AC 30 never substitutes another signed host login even when account selection finds one', async () => {
  const p = await peer();
  const hostId = p.t.ids.next('hst');
  await p.installs.service.detect({ kind, hostId }, caller);
  const {
    value: { credentialId },
  } = await p.installs.service.addLogin({ runtime: kind, hostId, isolated: true }, caller);
  const target = p.identity.hostId;
  expect(credentialId === p.credentialId).toBe(false);
  expect(hostId === target).toBe(false);
  expect(p.installs.facts(credentialId, target).credentialId).toBe(p.credentialId);
  expect(() => p.installs.hostFacts(credentialId, target)).toThrow(/runtime.blocked_by_policy/);
  expect(() => p.installs.hostFacts(p.credentialId, 'hst_local')).toThrow(
    /runtime.blocked_by_policy/,
  );
  const dispatch = createHostRuntimeDispatch(p);
  expect(dispatch(p.identity.runId).runtime.credentialId).toBe(p.credentialId);
  p.selected.credentialId = credentialId;
  expect(() => dispatch(p.identity.runId)).toThrow(/runtime.blocked_by_policy/);
  p.selected.credentialId = p.credentialId;
  p.t.db.conn
    .prepare("update runtime_authorizations set mac='unsigned' where id=?")
    .run(p.credentialId);
  expect(() => dispatch(p.identity.runId)).toThrow(/runtime.blocked_by_policy/);
});

it('L05 AC 30 refuses a different signed login even on the same host', async () => {
  const desktop = await peer(),
    host = await peer();
  const { issue, deliver, runState } = link(desktop, host);
  await desktop.grant();
  const request = issue();
  const { hostId } = host.identity;
  const {
    value: { credentialId },
  } = await host.installs.service.addLogin({ runtime: kind, hostId, isolated: true }, caller);
  const { facts } = host.installs.hostFacts(credentialId, hostId);
  expect(facts.credentialId === request.runtime.credentialId).toBe(false);
  Object.assign(host.selected, { credentialId, revision: facts.revision });
  expect(() => deliver(request)).toThrow(/runtime.blocked_by_policy/);
  expect(runState()).toMatchObject({ status: 'queued' });
  expect(host.engine.log.lastSeq(host.identity.sessionId)).toBe(0);
});

it('L05 AC 30 refuses a capped dispatch if an external instruction lacks coverage on the host', async () => {
  const desktop = await peer(),
    host = await peer();
  const { issue, deliver, runState } = link(desktop, host);
  const request = issue();
  expect(request.runtime.permissionMode).toBe('auto-edit');
  host.caps.external = true;
  expect(() => deliver(request)).toThrow(/runtime.blocked_by_policy/);
  expect(runState()).toMatchObject({ status: 'queued' });
  expect(host.engine.log.lastSeq(host.identity.sessionId)).toBe(0);
});
