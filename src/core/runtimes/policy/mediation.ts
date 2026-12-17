import { createHash } from 'node:crypto';
import * as z from 'zod';
import type { ToolClass } from '@koda/contracts/entities/tool';
import type { Db } from '../../db';
import type { Decision, DecisionInput, Guardrails, Taint } from '../../guardrails';
import { KodaError, type Clock, type IdGenerator } from '../../kernel';
import { canonicalJson, type ToolCallRequest, type ModelToolDefinition } from '../../tools';
import type { ExternalStart, ExternalTurn, ExternalKind } from '../ports';
import {
  kindOf,
  knownTool,
  riskClasses,
  requestFacts,
  requestSchema,
  bridged,
  type RequestInput,
} from './requests';

type Callback<T> = (
  start: ExternalStart,
  turn: ExternalTurn,
  request: RequestInput,
  signal: AbortSignal,
) => Promise<T>;
export interface MediationDeps {
  db: Db;
  ids: IdGenerator;
  clock: Clock;
  guardrails: Guardrails;
  taint: Taint;
  active(start: ExternalStart, turn: ExternalTurn, pid: number): boolean;
  audit(input: DecisionInput, decision: Decision): void;
  ask(input: DecisionInput, decision: Decision, signal: AbortSignal): Promise<boolean>;
  definitions(start: ExternalStart, turn: ExternalTurn): readonly ModelToolDefinition[];
  run(call: ToolCallRequest, signal: AbortSignal): Promise<unknown>;
  clientTool: Callback<unknown>;
  classes(name: string): readonly ToolClass[] | undefined;
}
const denied = () => new KodaError('runtime.blocked_by_policy');
const digest = (args: unknown) => createHash('sha256').update(canonicalJson(args)).digest('hex');
const model = z.union([
  z.string(),
  z.object({ modelResult: z.string() }).transform((r) => r.modelResult),
]);
async function untilAborted<T>(work: Promise<T>, signal: AbortSignal) {
  let abort: () => void = () => undefined;
  const interrupted = new Promise<never>((_, reject) => {
    abort = () => reject(denied());
  });
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });
  try {
    return await Promise.race([work, interrupted]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
type Write = { start: ExternalStart; pid: number; paths: string[]; tainted: boolean };
export function createRuntimeMediation(d: MediationDeps) {
  const writes = new WeakMap<ExternalTurn, Map<string, Write>>();
  const classify = (kind: ExternalKind, tool: string, input: unknown) =>
    riskClasses(kind, tool, input, d.classes);
  function assertActive(
    start: ExternalStart,
    turn: ExternalTurn,
    pid: number,
    signal: AbortSignal,
  ) {
    if (
      signal.aborted ||
      turn.signal.aborted ||
      start.signal.aborted ||
      !d.active(start, turn, pid)
    )
      throw denied();
  }
  const permission: Callback<boolean> = async (start, turn, raw, parent) => {
    const deadline = new AbortController();
    const cancel = d.clock.setTimer(10_000, () => deadline.abort());
    const signal = AbortSignal.any([parent, start.signal, turn.signal, deadline.signal]);
    try {
      const { pid, callId, tool, input } = requestSchema.parse(raw);
      assertActive(start, turn, pid, signal);
      const kind = kindOf(start);
      const name = bridged(kind, tool, input);
      if (name !== undefined && !d.definitions(start, turn).some((def) => def.name === name))
        return false;
      const classes = classify(kind, tool, input);
      const facts = await untilAborted(requestFacts(start, tool, input, classes), signal);
      const request: DecisionInput = {
        runId: turn.runId,
        stepId: d.ids.next('stp'),
        sessionId: start.sessionId,
        agentId: start.agentId,
        toolName:
          name ?? (knownTool(kind, tool) ? tool : `cli:${kind}:${digest(tool).slice(0, 40)}`),
        classes,
        argsDigest: digest(input),
        args: input,
        facts,
      };
      assertActive(start, turn, pid, signal);
      const decision = d.guardrails.decide(request);
      cancel();
      if (decision.decision !== 'ask' && name === undefined) {
        const { facts: _facts, ...safe } = request;
        d.audit({ ...safe, args: {} }, decision);
      }
      if (decision.decision === 'deny') return false;
      if (decision.decision === 'ask' && !(await approved())) return false;
      assertActive(start, turn, pid, signal);
      return trackWrite(turn, callId, {
        start,
        pid,
        paths: facts.paths?.filter((p) => p.access === 'write').map((p) => p.path) ?? [],
        tainted: decision.taint === 'tainted',
      });

      async function approved() {
        const reviewed = digest({ request, decision });
        if (!(await untilAborted(d.ask(request, decision, signal), signal))) return false;
        assertActive(start, turn, pid, signal);
        const latest = await untilAborted(requestFacts(start, tool, input, classes), signal);
        if (reviewed !== digest({ request, decision }) || digest(latest) !== digest(facts))
          return false;
        assertActive(start, turn, pid, signal);
        const check = d.guardrails.decide({ ...request, dispatchRecheck: true });
        return (
          check.decision === 'allow' ||
          (check.decision === 'ask' && digest(check) === digest(decision))
        );
      }
    } catch {
      return false;
    } finally {
      cancel();
    }
  };
  function trackWrite(turn: ExternalTurn, callId: string, write: Write) {
    if (!write.paths.length) return true;
    const pending = writes.get(turn) ?? new Map<string, Write>();
    if (pending.has(callId) || pending.size >= 256) return false;
    pending.set(callId, write);
    writes.set(turn, pending);
    return true;
  }
  async function finished(start: ExternalStart, turn: ExternalTurn, callId: string) {
    const pending = writes.get(turn);
    const write = pending?.get(callId);
    if (!write || write.start !== start) return;
    pending?.delete(callId);
    if (!write.tainted && d.taint.state(start.sessionId) !== 'tainted') return;
    for (const path of write.paths) {
      assertActive(start, turn, write.pid, turn.signal);
      if ((await start.workspace.realpath(path)) !== path) throw denied();
      const file = await start.workspace.read(path);
      if (!file) continue;
      assertActive(start, turn, write.pid, turn.signal);
      d.db.write((tx) =>
        d.taint.markFile(
          {
            path,
            hostId: start.hostId,
            sha256: file.sha256,
            sessionId: start.sessionId,
            runId: turn.runId,
          },
          tx,
        ),
      );
    }
  }
  const call: Callback<string> = async (start, turn, raw, parent) => {
    const signal = AbortSignal.any([parent, turn.signal, start.signal]);
    const { tool, input, pid, callId } = requestSchema.parse(raw);
    assertActive(start, turn, pid, signal);
    if (!d.definitions(start, turn).some((def) => def.name === tool)) throw denied();
    const output = await d.run(
      {
        runId: turn.runId,
        stepId: d.ids.next('stp'),
        sessionId: start.sessionId,
        agentId: start.agentId,
        providerCallId: callId,
        toolName: tool,
        args: input,
      },
      signal,
    );
    assertActive(start, turn, pid, signal);
    return model.parse(output);
  };
  const clientTool: Callback<unknown> = async (start, turn, raw, parent) => {
    const signal = AbortSignal.any([parent, turn.signal, start.signal]);
    const request = requestSchema.parse(raw);
    assertActive(start, turn, request.pid, signal);
    const result = await d.clientTool(start, turn, request, signal);
    assertActive(start, turn, request.pid, signal);
    return result;
  };
  return {
    permission,
    clientTool,
    finished,
    riskClasses: classify,
    call,
    tools(start: ExternalStart, turn: ExternalTurn, pid: number) {
      assertActive(start, turn, pid, turn.signal);
      return d.definitions(start, turn);
    },
  };
}
export type RuntimeMediation = ReturnType<typeof createRuntimeMediation>;
