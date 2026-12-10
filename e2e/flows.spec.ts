import { expect, test, type Page } from '@playwright/test';

/**
 * Key user flows, driven through roles and accessible names only so they survive
 * visual polish. Each test starts from a fresh browser context (clean localStorage).
 */

/** The page landmark. */
const main = (page: Page) => page.getByRole('main').first();

test.describe('shell', () => {
  test('collapses and expands the sidebar and one of its sections', async ({ page }) => {
    await page.goto('/#/tasks');
    const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
    // Collapsed, the sidebar becomes an icon rail without the conversation sections.
    const sections = sidebar.getByRole('region', { name: 'Launch' });
    await expect(sections).toBeVisible();

    const toggle = page.getByRole('banner').getByRole('button', { name: 'Toggle sidebar' });
    await toggle.click();
    await expect(sections).toBeHidden();
    await toggle.click();
    await expect(sections).toBeVisible();

    const launch = sidebar.getByRole('region', { name: 'Launch' });
    const section = launch.getByRole('button', { name: 'Toggle Launch' });
    await expect(section).toHaveAttribute('aria-expanded', 'true');
    await expect(launch.getByRole('button', { name: /^Nova / })).toBeVisible();
    await section.click();
    await expect(section).toHaveAttribute('aria-expanded', 'false');
    await expect(launch.getByRole('button', { name: /^Nova / })).toHaveCount(0);
    await section.click();
    await expect(launch.getByRole('button', { name: /^Nova / })).toBeVisible();
  });

  test('opens quick search with the keyboard and goes to a result', async ({ page }) => {
    await page.goto('/#/tasks');
    await expect(main(page).getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');

    const dialog = page.getByRole('dialog', { name: 'Search' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox', { name: 'Search' }).fill('reports');

    const target = dialog.getByRole('option', { name: /Go to Reports/ });
    await expect(target).toBeVisible();
    // Walk the list with the arrow keys until the command is the active option.
    for (let i = 0; i < 10; i++) {
      if ((await target.getAttribute('aria-selected')) === 'true') break;
      await page.keyboard.press('ArrowDown');
    }
    await expect(target).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');

    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/#\/reports/);
    await expect(main(page).getByRole('heading', { level: 1, name: 'Reports' })).toBeVisible();
  });
});

test.describe('settings', () => {
  test('switches theme and language', async ({ page }) => {
    await page.goto('/#/settings/appearance');
    const html = page.locator('html');
    const themes = main(page).getByRole('radiogroup', { name: 'Theme' });
    await themes.getByRole('radio', { name: 'Dark' }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');

    await main(page)
      .getByRole('radiogroup', { name: 'Theme' })
      .getByRole('radio', { name: 'Light' })
      .click();
    await expect(html).toHaveAttribute('data-theme', 'light');

    await main(page)
      .getByRole('navigation', { name: 'Settings' })
      .getByRole('button', { name: 'Language & region' })
      .click();
    await main(page).getByRole('combobox', { name: 'Language' }).click();
    await page.getByRole('option', { name: 'Português (Brasil)' }).click();

    await expect(html).toHaveAttribute('lang', 'pt-BR');
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'Configurações' }),
    ).toBeVisible();
  });
});

test.describe('agents', () => {
  test("opens an agent's editor and changes section", async ({ page }) => {
    await page.goto('/#/agents');
    await main(page)
      .getByRole('link', { name: /^Nova Team lead/ })
      .click();
    await expect(page).toHaveURL(/#\/agents\/nova/);

    const nav = main(page).getByRole('navigation', { name: 'Agent settings' });
    await nav.getByRole('button', { name: 'Instructions' }).click();
    await expect(main(page).getByRole('heading', { level: 2, name: 'Instructions' })).toBeVisible();
  });

  test('builds a new agent while the live preview follows along', async ({ page }) => {
    await page.goto('/#/agents/new');
    const preview = main(page).getByRole('complementary', { name: 'Live preview' });
    const next = main(page).getByRole('button', { name: 'Next', exact: true });

    await main(page).getByRole('button', { name: 'PR reviewer', exact: true }).click();
    await main(page).getByRole('button', { name: 'Generate' }).click();
    await expect(
      main(page).getByRole('heading', { level: 2, name: 'Give it an identity' }),
    ).toBeVisible();
    await expect(preview.getByRole('heading', { name: 'Iris' })).toBeVisible();

    await next.click();
    await main(page).getByRole('tab', { name: 'OpenAI' }).click();
    const chosen = main(page)
      .getByRole('radiogroup', { name: 'Model' })
      .getByRole('radio', { checked: true });
    const model = (await chosen.locator('span.font-medium').innerText()).trim();
    // The model line shows the chosen model with its family / provider mark.
    await expect(preview.getByText(model, { exact: true })).toBeVisible();
    await expect(preview.locator('[data-model] svg')).toBeVisible();

    await next.click();
    await main(page)
      .getByRole('radiogroup', { name: 'Access to Slack' })
      .getByRole('radio', { name: 'Read & write' })
      .click();
    await expect(preview.getByRole('img', { name: 'Slack' })).toBeVisible();
    await expect(preview.getByRole('img', { name: 'GitHub' })).toBeVisible();
  });
});

test.describe('chat blocks', () => {
  test('answers a decision box', async ({ page }) => {
    await page.goto('/#/chat/dm-rune');
    const decision = main(page)
      .getByRole('group', { name: 'Delete the legacy /plans page?' })
      .first();
    await decision.getByRole('button', { name: /Keep a redirect/ }).click();
    await expect(main(page).getByText('You chose').first()).toBeVisible();
    await expect(
      main(page).getByRole('strong').filter({ hasText: 'Keep a redirect' }),
    ).toBeVisible();
  });

  test('submits a form block', async ({ page }) => {
    await page.goto('/#/chat/dm-rune');
    const form = main(page).getByRole('form', { name: 'Launch details for the pricing page' });
    await form.getByRole('textbox', { name: 'Headline' }).fill('Pricing for every team');
    await form.getByRole('textbox', { name: 'Launch date' }).fill('2026-12-12');
    await form.getByRole('button', { name: 'Send details' }).click();

    await expect(main(page).getByText('Launch details for the pricing page · sent')).toBeVisible();
    await expect(
      main(page).getByRole('definition').filter({ hasText: 'Pricing for every team' }),
    ).toBeVisible();
  });
});

test.describe('code', () => {
  test('toggles the diff between unified and split', async ({ page }) => {
    await page.goto('/#/code/acme-web/changes/wt-checkout');
    const layout = main(page).getByRole('radiogroup', { name: 'Diff layout' });
    const diff = main(page).locator('[data-diff-mode]');

    await expect(layout.getByRole('radio', { name: 'Unified' })).toBeChecked();
    await expect(diff).toHaveAttribute('data-diff-mode', 'unified');

    await layout.getByRole('radio', { name: 'Split' }).click();
    await expect(layout.getByRole('radio', { name: 'Split' })).toBeChecked();
    await expect(diff).toHaveAttribute('data-diff-mode', 'split');

    await layout.getByRole('radio', { name: 'Unified' }).click();
    await expect(diff).toHaveAttribute('data-diff-mode', 'unified');
  });

  test('counts a pull request opened from Changes in the Pull requests tab', async ({ page }) => {
    await page.goto('/#/code/acme-internal/changes/wt-handoff');
    const pulls = main(page)
      .getByRole('tablist', { name: 'Project sections' })
      .getByRole('tab', { name: /Pull requests/ });
    await expect(pulls).toBeVisible();
    const before = Number((await pulls.textContent())?.match(/\d+/)?.[0] ?? 0);

    const stageAll = main(page).getByRole('button', { name: 'Stage all files' });
    if (await stageAll.isVisible()) await stageAll.click();
    await main(page).getByRole('button', { name: 'Generate' }).click();
    await main(page)
      .getByRole('button', { name: /^Commit \d/ })
      .click();
    await main(page)
      .getByRole('button', { name: /^Push \d/ })
      .click();
    await main(page).getByRole('button', { name: 'Create pull request' }).click();
    await expect(main(page).getByRole('button', { name: /^View pull request/ })).toBeVisible();
    await expect(pulls).toContainText(String(before + 1));
  });
});

test.describe('tasks', () => {
  test('moves a task with its "Move to" menu', async ({ page }) => {
    await page.goto('/#/tasks');
    const card = (column: string) =>
      main(page)
        .getByRole('region', { name: column })
        .getByRole('article')
        .filter({ hasText: 'KODA-44' });
    await expect(card('Needs you')).toHaveCount(1);

    await main(page).getByRole('button', { name: 'Actions for KODA-44' }).click();
    await page.getByRole('menuitem', { name: 'Move to' }).click();
    await page.getByRole('menuitemradio', { name: 'Planned' }).click();

    await expect(card('Planned')).toHaveCount(1);
    await expect(card('Needs you')).toHaveCount(0);
  });

  test('opens the new task dialog from /tasks?new=1', async ({ page }) => {
    await page.goto('/#/tasks?new=1');
    const dialog = page.getByRole('dialog', { name: 'New task' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Title' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });
});
