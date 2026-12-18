import { expect, test } from './fixtures';

test('L16 AC 4: sign in again from the Git profile account and keep the drawer', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/integrations?integration=github&account=gh-maya');
  const drawer = page.getByRole('dialog', { name: 'GitHub', exact: true });
  await expect(drawer).toContainText('@maya-costa');
  await drawer.getByRole('button', { name: 'Reconnect', exact: true }).first().press('Enter');
  const flow = page.getByRole('dialog', { name: 'Reconnect GitHub' });
  await flow.getByRole('radio', { name: /Device code/ }).check();
  const appId = flow.getByRole('textbox', { name: 'App client ID' });
  const reconnect = flow.getByRole('button', { name: 'Reconnect', exact: true });
  await expect(appId).toHaveAttribute('required', '');
  await reconnect.click();
  await expect(appId).toBeFocused();
  await appId.fill('public-app');
  await reconnect.click();
  const success = page.getByRole('dialog', { name: 'GitHub is connected' });
  await expect(success).toContainText('@maya-costa');
  await success.getByRole('button', { name: 'Done' }).click();
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Reconnect', exact: true })).toHaveCount(0);
});

test('L16 AC 1: search fallback opens a request link without forwarding the search text', async ({
  page,
}) => {
  await page.goto('/#/integrations');
  await page.getByPlaceholder('Search apps and MCP servers').fill('no_match_private_text');
  await expect(page.getByRole('link', { name: /Request it/i })).toHaveAttribute(
    'href',
    'https://github.com/ryan-mf-eloy/koda/issues/new',
  );
});
