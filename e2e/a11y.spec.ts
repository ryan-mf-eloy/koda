import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { routes } from './routes';

/**
 * axe-core on every route in both themes. Serious and critical violations fail;
 * minor and moderate ones are left to design review.
 */

/** Known issues, excluded per rule and route until they are fixed. */
const known: { rule: string; routes: string[]; why: string }[] = [];

for (const theme of ['dark', 'light'] as const) {
  for (const route of routes) {
    test(`${route.name} (${theme}) has no serious a11y violations`, async ({ page }) => {
      await page.goto(`/?theme=${theme}#${route.path}`);
      await expect(page.locator('#root')).not.toBeEmpty();
      await page.waitForLoadState('networkidle');

      const disabled = known.filter((k) => k.routes.includes(route.name)).map((k) => k.rule);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .disableRules(disabled)
        .analyze();

      const blocking = violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => ({
          rule: v.id,
          impact: v.impact,
          targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
        }));
      expect(blocking).toEqual([]);
    });
  }
}
