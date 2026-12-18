import { isDeepStrictEqual } from 'node:util';
import * as z from 'zod';
import { CodePathSchema } from '@koda/contracts/entities/code';
import { PermissionModeSchema, permissionModeRank } from '@koda/contracts/entities/common';
import { CliRuntimeSchema, CredentialIdSchema } from '@koda/contracts/entities/provider';
import {
  InstallKindSchema,
  RuntimeAckIdSchema,
  RuntimeAckRowsSchema,
} from '@koda/contracts/entities/runtime-access';
import { Sha256Schema } from '@koda/contracts/entities/uploads';
import { idSchema } from '@koda/contracts/schemas/ids';
import { KodaError } from '../../kernel';
import { disposition } from './matrix';
import type { HostRuntimeDispatchDeps, HostRuntimeAcceptanceDeps, PolicyFacts } from './ports';

const scope = z.strictObject({
  runId: idSchema('run'),
  sessionId: idSchema('ses'),
  agentId: idSchema('agt'),
  hostId: idSchema('hst').refine((id) => id !== 'hst_local'),
  installation: InstallKindSchema,
});
const selection = scope.extend({ credentialId: CredentialIdSchema, revision: Sha256Schema });
const runtime = z
  .strictObject({
    kind: CliRuntimeSchema,
    credentialId: CredentialIdSchema,
    configDir: CodePathSchema.nullable(),
    permissionMode: PermissionModeSchema,
    fullAccessAckId: RuntimeAckIdSchema.optional(),
    ackRows: RuntimeAckRowsSchema.min(1).optional(),
  })
  .refine((r) =>
    r.fullAccessAckId === undefined
      ? r.ackRows === undefined
      : r.permissionMode === 'full-access' && r.ackRows !== undefined,
  );
const bundle = scope.extend({ ackVersion: z.int().positive(), runtime });
export type HostRuntimeBundle = z.infer<typeof bundle>;

function checked(input: unknown) {
  const parsed = bundle.safeParse(input);
  if (!parsed.success) throw new KodaError('runtime.protocol_error');
  return parsed.data;
}

function current(d: HostRuntimeDispatchDeps | HostRuntimeAcceptanceDeps, runId: string) {
  if (!scope.shape.runId.safeParse(runId).success) throw new KodaError('runtime.protocol_error');
  const bound = selection.safeParse(d.select(runId));
  if (!bound.success || bound.data.runId !== runId)
    throw new KodaError('runtime.blocked_by_policy');
  const { credentialId, revision, ...identity } = bound.data;
  const { facts: login, configDir } = d.installs.hostFacts(credentialId, identity.hostId);
  if (
    login.revision !== revision ||
    login.installation !== identity.installation ||
    login.hostId !== identity.hostId ||
    login.credentialId !== credentialId
  )
    throw new KodaError('runtime.blocked_by_policy');
  const { mode, caps, externalAcks } = d.permissions(runId);
  const facts: PolicyFacts = {
    ...login,
    agentId: identity.agentId,
    targetKey: identity.hostId,
    mode,
    externalAcks,
  };
  const binding = { kind: login.runtime, credentialId, configDir };
  return { identity, facts, caps, binding, selected: bound.data };
}

export function createHostRuntimeDispatch(d: HostRuntimeDispatchDeps) {
  return (runId: string): HostRuntimeBundle => {
    const { identity, facts, caps, binding } = current(d, runId);
    const { mode, ackId, ackRows } = d.policy.dispatch(facts, caps);
    return checked({
      ...identity,
      ackVersion: facts.ackVersion,
      runtime: {
        ...binding,
        permissionMode: mode,
        ...(ackId ? { fullAccessAckId: ackId, ackRows } : {}),
      },
    });
  };
}

function receivedRuntime(d: HostRuntimeAcceptanceDeps, runId: string, input: unknown) {
  const received = checked(input);
  if (received.runId !== runId || !isDeepStrictEqual(received, d.authorized(runId)))
    throw new KodaError('runtime.ack_stale');
  const { runtime, ackVersion, ...identity } = received;
  const { permissionMode, fullAccessAckId, ackRows, ...login } = runtime;
  const peer = current(d, runId);
  if (!isDeepStrictEqual(peer.identity, identity) || !isDeepStrictEqual(peer.binding, login))
    throw new KodaError('runtime.blocked_by_policy');

  const { facts, caps, selected } = peer;
  if (permissionModeRank(permissionMode) < permissionModeRank(facts.mode))
    facts.mode = permissionMode;
  // A host-local grant cannot cover a desktop dispatch.
  const accepted = ackVersion === facts.ackVersion ? (ackRows ?? []) : [];
  const decision = disposition(
    facts,
    caps,
    accepted,
    fullAccessAckId ?? null,
    d.rowMac.reader.capAtAsk(),
  );
  return { selected, decision, permissionMode };
}

export function createHostRuntimeAcceptance(d: HostRuntimeAcceptanceDeps) {
  return (runId: string, input: unknown) => {
    const { selected, decision, permissionMode } = receivedRuntime(d, runId, input);
    return d.db.write((tx) => {
      if (d.admit(tx, selected, decision.mode) !== true) throw new KodaError('db.conflict');
      const { runtime, fullAccess } = decision.view;
      if (permissionMode === 'full-access' && fullAccess.ackRequired) {
        d.log.append(tx, selected.sessionId, {
          type: 'runtime.full_access_capped',
          principal: 'system',
          runId,
          payload: {
            runId,
            runtime,
            targetKey: selected.hostId,
            unenforced: fullAccess.unenforced.map((row) => row.guardrail),
          },
        });
      }
      return decision;
    });
  };
}
