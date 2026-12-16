import { realpathSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { expect } from '@playwright/test';
import { test } from './desktop';
import { defaultRoutes } from '../../test/fake-provider-http';
import { mainWindow, rpc } from './launch';
import { createNativeChat, navigateToChat } from './native-chat';

test('L07 §9 and L14 §9: real chat selects an attachment by grant and restores it on reload', async ({
  desktop,
}) => {
  const server = await desktop.provider([...defaultRoutes]);
  const app = await desktop.launch({ provider: server });
  const page = await mainWindow(app);
  const { conversationId } = await createNativeChat(app, desktop, server);
  const composer = await navigateToChat(page, conversationId);
  await expect(page.getByRole('button', { name: /Dictation/ })).toBeDisabled();
  await expect(
    page.getByRole('link', { name: 'Connect a model that can transcribe speech' }),
  ).toHaveAttribute('href', /#?\/?settings\/providers$/);
  await composer.fill('/plan');
  await composer.press('Enter');
  await page.getByRole('button', { name: 'Cancel plan mode' }).click();
  const name = 'field-notes.txt';
  const body = 'Local recording notes for this conversation.';
  const file = join(desktop.homeDir, name);
  writeFileSync(file, body);
  await app.evaluate(({ dialog }, path) => {
    const original = dialog.showOpenDialog;
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original;
      return { filePaths: [path], canceled: false };
    };
  }, file);
  await page.getByRole('button', { name: 'Add files and more' }).click();
  await page.getByRole('menuitem', { name: /Upload file/ }).click();
  const remove = page.getByRole('button', { name: 'Remove ' + name });
  await expect(remove).toBeVisible();
  await expect(composer).toHaveValue('');
  await composer.press('Enter');
  await expect(remove).toBeHidden();
  await expect(page.getByRole('main').getByText('ok', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /of context used/ })).toBeVisible();
  await page.reload();
  await navigateToChat(page, conversationId);
  await page.getByRole('button', { name: /field-notes\.txt/ }).click();
  await expect(page.getByText(body, { exact: true })).toBeVisible();
});

test('L25 §3.1: find an artifact by its body and open its current viewer', async ({ desktop }) => {
  const server = await desktop.provider([...defaultRoutes]);
  const app = await desktop.launch({ provider: server });
  const page = await mainWindow(app);
  const { conversationId, agentId, outputDir } = await createNativeChat(app, desktop, server);
  await navigateToChat(page, conversationId);
  const name = 'review-notes.md';
  expect(realpathSync(outputDir).startsWith(realpathSync(desktop.homeDir) + sep)).toBe(true);
  const path = join(outputDir, name);
  writeFileSync(path, '# Reviewed notes\n\nThe lighthouse is a useful landmark.');
  const {
    value: { id },
  } = await rpc<{ value: { id: string } }>(app, 'artifacts.track', { agentId, path });
  await expect
    .poll(async () => {
      const { groups } = await rpc<{ groups: { items: { entityId: string }[] }[] }>(
        app,
        'search.query',
        { q: 'lighthouse', scope: 'artifacts' },
      );
      return groups.flatMap((group) => group.items.map((hit) => hit.entityId));
    })
    .toContain(id);
  await page.keyboard.press('ControlOrMeta+k');
  const search = page.getByRole('dialog', { name: 'Search' });
  await search.getByRole('combobox', { name: 'Search' }).fill('lighthouse');
  const hit = search.getByRole('option', { name: /review-notes/ });
  await expect(hit.locator('mark')).toHaveText('lighthouse');
  await hit.click();
  await expect(page).toHaveURL(new RegExp('artifact=' + id));
  await expect(page.getByRole('dialog').getByText(/useful landmark/)).toBeVisible();
});
