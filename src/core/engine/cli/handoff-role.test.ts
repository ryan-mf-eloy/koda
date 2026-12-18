import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { KodaError } from '../../kernel';
import { summaryInstructions } from '../../context';
import { MODEL_A, MODEL_B, PRV_A } from '../runs/testing';
import { fixture } from './testing';

let h: ReturnType<typeof fixture>;
beforeEach(() => {
  h = fixture(migratedTestDb());
  h.state.kind = 'native';
  const { runId } = h.send(h.conversationId, 'The final message');
  h.core.transitions.apply(runId, 'final', 'system');
  h.state.kind = 'codex';
  h.deps.role.resolveRole = () => ({
    modelId: MODEL_A,
    runtime: 'codex',
    cli: { credentialId: h.credentialId, installation: 'codex', revision: h.state.revision },
  });
});
afterEach(async () => {
  await h.close();
});

const change = () =>
  h.service.switchModel(
    { id: h.conversationId, modelId: MODEL_B, providerConnectionId: PRV_A },
    'local-desktop',
  );

it.each([
  'runtime.protocol_error',
  'runtime.one_shot_unsupported',
  'runtime.start_timeout',
] as const)('L05 §5.13: a failed CLI summary (%s) uses only the last message', async (code) => {
  h.deps.oneShot = async () => {
    throw new KodaError(code);
  };
  expect((await change()).value.handoff).toBe(true);
  expect([...h.objects.values()]).toEqual(['The final message']);
});
it('L05 §5.13: the 60 s deadline degrades a stalled CLI job and aborts it', async () => {
  const aborted = vi.fn();
  const started = vi.fn();
  h.deps.oneShot = ({ signal }) =>
    new Promise((_, reject) => {
      signal.addEventListener(
        'abort',
        () => {
          aborted();
          reject(signal.reason);
        },
        { once: true },
      );
      started();
    });
  const job = change();
  await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
  h.clock.advance(60_000);
  expect((await job).value.handoff).toBe(true);
  expect(aborted).toHaveBeenCalledOnce();
  expect([...h.objects.values()]).toEqual(['The final message']);
});
it('L06 AC 73: a different account revision invalidates a summary even on the same model', async () => {
  h.deps.oneShot = async () => {
    h.state.revision += '-next';
    return {
      text: summaryInstructions().split('\n').slice(1).join('\n') + '\nSummary',
      usage: null,
    };
  };
  await expect(change()).rejects.toMatchObject({ code: 'handoff.failed' });
  expect(h.objects.size).toBe(0);
});
