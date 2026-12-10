import AxeBuilder from '@axe-core/playwright';

import { expect, test, type Page } from './fixtures';
import { routes } from './routes';

/** @axe-core/playwright types `page` against its own Playwright copy; the runtime object is the same. */
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

/**
 * axe-core on every route in both themes and in pt-BR, with no rules disabled. Serious and critical
 * violations fail; minor and moderate ones are left to design review.
 */

type Theme = 'dark' | 'light';

/** Dark and light in English, plus one pt-BR pass: longer copy and translated names. */
const passes: { theme: Theme; lang?: string; label: string }[] = [
  { theme: 'dark', label: 'dark' },
  { theme: 'light', label: 'light' },
  { theme: 'dark', lang: 'pt-BR', label: 'dark, pt-BR' },
];

/**
 * Waits for entrance animations to end. axe reads colours mid-fade as low contrast, which on a
 * slow machine fails pages that are fine once they have settled.
 */
async function settle(page: Page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => {
      const end = animation.effect?.getComputedTiming().endTime;
      return animation.playState !== 'running' || end === Infinity;
    }),
  );
  await page.waitForTimeout(300);
}

for (const { theme, lang, label } of passes) {
  for (const route of routes) {
    test(`${route.name} (${label}) has no serious a11y violations`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.goto(`/?theme=${theme}${lang ? `&lang=${lang}` : ''}#${route.path}`);
      await expect(page.locator('#root')).not.toBeEmpty();
      await page.waitForLoadState('networkidle');
      await settle(page);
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
