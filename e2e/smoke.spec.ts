import { expect, test } from '@playwright/test';
import { routes } from './routes';

for (const route of routes) {
  test(`${route.name} renders without errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url})`);
    });

    await page.goto(`/#${route.path}`);
    await expect(page.locator('#root')).not.toBeEmpty();
    await page.waitForLoadState('networkidle');

    expect(errors).toEqual([]);
  });
}
