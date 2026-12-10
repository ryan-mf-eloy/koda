import AxeBuilder from '@axe-core/playwright';
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { routes } from './routes';
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const only = process.env.AUDIT_ROUTES?.split(',');
for (const theme of ['dark', 'light']) {
  for (const route of routes.filter((r) => !only || only.includes(r.name))) {
    test(`audit ${route.name} ${theme}`, async ({ page }) => {
      await page.goto(`/?theme=${theme}#${route.path}`);
      await expect(page.locator('#root')).not.toBeEmpty();
      await page.waitForLoadState('networkidle');
      const { violations } = await new AxeBuilder({ page: page as unknown as AxePage })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      const out = violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => ({
          rule: v.id,
          nodes: v.nodes.map((n) => ({ t: n.target.join(' '), html: n.html.slice(0, 200), msg: n.failureSummary?.slice(0, 300) })),
        }));
      writeFileSync(`/tmp/claude-0/s/271450570103/scratchpad/round2/audit-${route.name}-${theme}.json`, JSON.stringify(out, null, 1));
    });
  }
}
