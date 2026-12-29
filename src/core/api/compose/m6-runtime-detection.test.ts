import { expect, it } from 'vitest';
import { acpDesktop, connect, register } from './m6-acp-client-fixture';

it.each(['an explicit detection', 'the background pass after boot'])(
  'L05 §5.3 R4060: %s keeps the authority of a turn that waits for approval',
  { timeout: 60_000 },
  async (trigger) => {
    const app = await acpDesktop();
    const amber = await register(app, 'Amber');
    const chat = await connect(app, amber.child, amber.kind, amber.connectionId);
    const { runId } = (await chat.send('permission')).value;
    await app.waitForRun(runId, 'waiting_approval');
    const pending = async () => (await app.client.approvals.list({ state: 'pending' })).items;
    const [approval] = await pending();
    if (!approval) throw new Error('Missing approval');
    const detected = () =>
      app.db
        .prepare("select count(*) from events where name='runtime.detected' and payload like ?")
        .pluck()
        .get('%' + amber.kind + '%') as number;
    const before = detected();
    if (trigger.startsWith('an explicit')) await app.client.runtimes.detect({ kind: amber.kind });
    else app.clock.advance(5000);
    await expect.poll(detected, { timeout: 15_000 }).toBeGreaterThan(before);

    expect(await pending()).toHaveLength(1);
    await app.client.approvals.answer({ approvalId: approval.id, answer: 'allow-once' });
    await app.waitForRun(runId);
    expect(amber.child.lines().at(-1)).toBe('permission once');
  },
);
