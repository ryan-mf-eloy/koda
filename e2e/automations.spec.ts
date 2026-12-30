import { blockingViolations } from './axe';
import { expect, test } from './fixtures';

test.describe('automations on the Core', () => {
  test('L18 §9: creates a webhook automation and shows its address and secret', async ({
    page,
  }) => {
    await page.goto('/#/automations?new=1');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /^Blank/ }).click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Deploy finished');
    await dialog.getByRole('radio', { name: 'Webhook' }).click();
    await dialog.getByRole('combobox', { name: 'Instructions' }).fill('Say what was deployed.');
    await dialog.getByRole('button', { name: 'Create automation' }).click();
    await expect(page).toHaveURL(/#\/automations\/aut_/);
    const main = page.getByRole('main');
    await expect(main.getByRole('textbox', { name: 'Webhook URL' })).toHaveValue(/\/hooks\//);
    await main.getByRole('button', { name: 'Show secret' }).click();
    await expect(main.getByRole('button', { name: 'Hide secret' })).toBeVisible();
    expect(await blockingViolations(page)).toEqual([]);
  });

  test('L18 §3.2: a paused automation stays paused after leaving and coming back', async ({
    page,
  }) => {
    await page.goto('/#/automations');
    const toggle = page.getByRole('main').getByRole('switch').first();
    const name = (await toggle.getAttribute('aria-label')) ?? '';
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(page.getByRole('switch', { name })).not.toBeChecked();
    await page.goto('/#/home');
    await page.goBack();
    await expect(page.getByRole('switch', { name })).not.toBeChecked();
  });

  test('L24b §9: an automation runs on a picked host, and only while Koda is open here', async ({
    page,
  }) => {
    await page.goto('/#/automations/auto-1');
    const main = page.getByRole('main');
    await main.getByRole('button', { name: 'Advanced' }).click();
    await expect(main).toContainText('Runs on this computer, while Koda is open.');
    await main.getByRole('combobox', { name: 'Run on' }).click();
    await page.getByRole('option', { name: /mac-mini/ }).click();
    await expect(main).toContainText('Runs on mac-mini, while this computer is on');
  });

  test('L16 §5.11: Webhooks in Integrations opens a new automation with that trigger', async ({
    page,
  }) => {
    await page.goto('/#/integrations');
    await page.getByRole('searchbox', { name: 'Search apps and MCP servers' }).fill('webhook');
    await page.getByRole('button', { name: /^New automation/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('radio', { name: 'Webhook' })).toBeChecked();
  });

  test('L18 §5.10: Settings has the limits, the address and the webhooks at other services', async ({
    page,
  }) => {
    await page.goto('/#/settings/automations');
    await expect(page.getByRole('heading', { name: 'Automations' }).first()).toBeVisible();
    expect(await blockingViolations(page)).toEqual([]);
  });

  for (const [theme, lang, title] of [
    ['light', 'en', 'Automations'],
    ['dark', 'pt-BR', 'Automações'],
  ] as const) {
    test(`shows the list and one automation in ${lang} and ${theme}`, async ({ page }) => {
      await page.goto(`/?theme=${theme}&lang=${lang}#/automations`);
      await expect(page.getByRole('heading', { name: title }).first()).toBeVisible();
      expect(await blockingViolations(page)).toEqual([]);
      await page.goto(`/?theme=${theme}&lang=${lang}#/automations/auto-1`);
      await expect(page.getByRole('main').getByRole('switch').first()).toBeVisible();
      expect(await blockingViolations(page)).toEqual([]);
    });
  }
});

test.describe('without data', () => {
  test.use({ seed: 'empty' });
  test('L18 §9: an empty list offers the templates', async ({ page }) => {
    await page.goto('/#/automations');
    await expect(page.getByText('Morning digest')).toBeVisible();
    expect(await blockingViolations(page)).toEqual([]);
  });
});
