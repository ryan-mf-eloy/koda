import AxeBuilder from '@axe-core/playwright';

import { expect, test } from '@playwright/test';
import { routes } from './routes';

/** @axe-core/playwright types `page` against its own Playwright copy; the runtime object is the same. */
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

/**
 * axe-core on every route in both themes, with no rules disabled. Serious and critical
 * violations fail; minor and moderate ones are left to design review.
 */

type Theme = 'dark' | 'light';

for (const theme of ['dark', 'light'] as Theme[]) {
  for (const route of routes) {
    test(`${route.name} (${theme}) has no serious a11y violations`, async ({ page }) => {
      await page.goto(`/?theme=${theme}#${route.path}`);
      await expect(page.locator('#root')).not.toBeEmpty();
      await page.waitForLoadState('networkidle');
      const { violations } = await new AxeBuilder({ page: page as unknown as AxePage })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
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
