import { expect, test } from './fixtures';

test.use({ transport: 'mock', reducedMotion: 'reduce' });

test('L15 §5.13.1: review a prompt and resource together in an unsent draft', async ({ page }) => {
  await page.goto('/?lang=en#/chat/dm-nova');
  const box = page.getByRole('textbox', { name: /Message Nova/ });
  await box.fill('Review');
  const dialog = page.getByRole('dialog', { name: 'From MCP' });
  const pick = async (name: string) => {
    await page.getByRole('button', { name: 'Add files and more' }).press('Enter');
    await page.getByRole('menuitem', { name: 'From MCP' }).click();
    await dialog.getByRole('button', { name: 'filesystem' }).click();
    await dialog.getByRole('button', { name }).click();
  };
  await pick('Summary');
  await dialog.getByRole('textbox', { name: /topic/ }).fill('shipments');
  await dialog.getByRole('button', { name: 'Insert into draft' }).click();
  await expect(box).toHaveValue('Review\nSummarize shipments.');
  await pick('README');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Remove resource.txt' })).toBeVisible();
  await expect(box).toHaveValue('Review\nSummarize shipments.');
});
