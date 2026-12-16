import { describe, expect, it } from 'vitest';
import type { ShellJobOutputItem } from '@koda/contracts/entities/tool';
import { LEGS, type TransportFactory } from './transport';
import { startTool } from './m3-tool-runs';

// More than one redaction window so the marker is visible while the job is alive.
const marker = 'contract-ready';
const output = marker + ' ok'.repeat(120);
const command =
  process.platform === 'win32'
    ? `Write-Output '${output}'; Start-Sleep -Seconds 30`
    : `echo '${output}'; sleep 30`;

async function launch(factory: TransportFactory) {
  const { client, runId, readRun } = await startTool(factory, 'shell', {
    command,
    background: true,
  });
  const state = async () => (await readRun()).state;
  await expect.poll(state, { timeout: 15_000 }).toMatch(/^(waiting_approval|completed)$/);
  if ((await state()) === 'waiting_approval') {
    const { items } = await client.approvals.list({ state: 'pending' });
    const approval = items.find(
      (candidate) => candidate.runId === runId && candidate.toolName === 'shell',
    );
    if (!approval) throw new Error('expected approval of this shell call');
    await client.approvals.answer({ approvalId: approval.id, answer: 'allow-once' });
  }
  await expect.poll(state, { timeout: 15_000 }).toBe('completed');
  const run = await readRun();
  const step = run.steps.find((step) => step.toolName === 'shell');
  if (!step) throw new Error('expected a shell step');
  const call = await client.toolCalls.get({ stepId: step.id });
  const job = async () =>
    (await client.shellJobs.list({ sessionId: run.sessionId })).items.find(
      (row) => row.stepId === step.id,
    );
  return { client, run, call, job };
}

async function readAll(stream: AsyncIterable<ShellJobOutputItem>) {
  const items = [];
  for await (const item of stream) items.push(item);
  return items;
}

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`background jobs on the ${leg.name} Core`, () => {
    for (const action of ['kill', 'archive', 'kill switch']) {
      it(`L08 AC 12: the job outlives the run and streams until ${action}`, async (ctx) => {
        const { client, run, call, job } = await launch(leg.factory);
        if (leg.name === 'real' && call.decisionReason === 'sandbox_unavailable') {
          const local = (await client.guardrails.state({})).sandbox.find(
            (s) => s.target === 'local',
          );
          expect(local?.allowUnsandboxed).toBe(false);
          expect(['unavailable', 'unsandboxed', 'not_applicable']).toContain(local?.status);
          expect(call).toMatchObject({ status: 'denied', errorCode: 'guardrail.denied' });
          expect(await job()).toBeUndefined();
          ctx.skip('The Core refused to start a process without a working sandbox.');
        }
        expect(call.status).toBe('done');
        const started = await job();
        if (!started) throw new Error('expected a background shell job');
        const jobId = started.id;
        const controller = new AbortController();
        try {
          expect(started.status).toBe('running');
          await expect
            .poll(async () => (await job())?.outputBytes, { timeout: 10_000 })
            .toBeGreaterThan(marker.length);
          const stream = await client.shellJobs.output(
            { jobId, after: 0 },
            { signal: controller.signal },
          );
          const first = await stream.next();
          expect(first.value).toMatchObject({
            kind: 'chunk',
            offset: 0,
            text: expect.stringContaining(marker),
          });
          if (action === 'kill') {
            expect((await client.shellJobs.kill({ jobId })).value).toEqual({ ok: true });
          } else if (action === 'archive') {
            await client.sessions.clear({ conversationId: run.conversationId });
            await client.conversations.archive({ id: run.conversationId });
          } else {
            await client.guardrails.engageKillSwitch({});
          }
          // A kill request updates the job state before its output pump drains.
          expect((await job())?.status).toBe('killed');
          const rest = await readAll(stream);
          expect(rest.at(-1)).toMatchObject({ kind: 'exited', status: 'killed' });
          const ended = await job();
          if (!ended) throw new Error('a killed job keeps its output');
          expect(ended.endedAt).not.toBeNull();
          const tail = await readAll(
            await client.shellJobs.output({ jobId, after: ended.outputBytes - 2 }),
          );
          expect(tail).toMatchObject([
            { kind: 'chunk', offset: ended.outputBytes - 2 },
            { kind: 'exited', status: 'killed' },
          ]);
          expect(Date.parse(started.expiresAt) - Date.parse(started.startedAt)).toBe(
            8 * 60 * 60_000,
          );
        } finally {
          controller.abort();
          if ((await job())?.status === 'running') await client.shellJobs.kill({ jobId });
        }
      });
    }
  });
}
