import { expect } from '@playwright/test';
import { test } from './desktop';
import { mainWindow, rpc } from './launch';

test('L11 agent memory pins survive a renderer reload and the editor can reopen history', async ({
  desktop,
}) => {
  const app = await desktop.launch();
  const page = await mainWindow(app);
  await rpc(app, 'vault.setup', { method: 'passphrase', passphrase: desktop.passphrase });
  await rpc(app, 'onboarding.complete', {
    skipped: true,
    idempotencyKey: '01JM0CK00000000000000E2E01',
  });
  const { value } = await rpc<{ value: { id: string }[] }>(app, 'onboarding.createTeam', {
    starters: [{ id: 'lead', name: 'Iris', role: 'Reviewer' }],
    idempotencyKey: '01JM0CK00000000000000E2E04',
  });
  const agentId = value[0]!.id;
  await page.reload();
  await page.evaluate((id) => {
    window.location.hash = '#/agents/' + id + '?section=memory';
  }, agentId);
  await page.getByRole('button', { name: 'Add memory', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Trip preferences');
  await dialog.getByRole('textbox', { name: 'What to remember' }).fill('Prefer rail travel.');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const row = page.getByRole('listitem').filter({ hasText: 'Trip preferences' });
  await row.hover();
  await row.getByRole('button', { name: 'Pin', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Unpin' })).toBeAttached();
  await page.reload();
  await expect(row.getByRole('button', { name: 'Unpin' })).toBeAttached();
  await row.hover();
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByText('History', { exact: true })).toBeVisible();
  const counts = await rpc<{ pinned: number }>(app, 'memory.counts', { agentId });
  expect(counts.pinned).toBe(1);
});
