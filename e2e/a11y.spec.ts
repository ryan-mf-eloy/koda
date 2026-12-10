import AxeBuilder from '@axe-core/playwright';

import { expect, test } from '@playwright/test';
import { routes } from './routes';

/** @axe-core/playwright types `page` against its own Playwright copy; the runtime object is the same. */
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

/**
 * axe-core on every route in both themes. Serious and critical violations fail;
 * minor and moderate ones are left to design review.
 */

type Theme = 'dark' | 'light';

/**
 * Known issues outside the reviewed screens, excluded per rule, route and theme. Each entry
 * names the component to fix; delete the entry once that component passes.
 */
const ALL = routes.map((r) => r.name);
const known: { rule: string; routes: string[]; themes?: Theme[]; why: string }[] = [
  {
    rule: 'aria-meter-name',
    routes: ALL,
    why: 'Status bar usage meters (role="meter", w-6) and chat header context ring have no accessible name.',
  },
  {
    rule: 'label-content-name-mismatch',
    routes: ALL,
    why: 'Sidebar rows, the Account button, the composer model picker and status bar buttons set an aria-label that does not contain their visible text; also task agent links and automation weekday toggles.',
  },
  {
    rule: 'color-contrast',
    routes: ALL,
    themes: ['light'],
    why: 'Light tokens: text-success, text-danger, text-info (and their -soft chips) and text-fg-muted on bg-selected / bg-sunken fall between 2.5:1 and 4.47:1.',
  },
  {
    rule: 'color-contrast',
    routes: [
      'chat-rich',
      'chat-session',
      'inbox',
      'task-detail',
      'automation-detail',
      'integrations',
      'providers',
    ],
    themes: ['dark'],
    why: 'text-fg-faint step counts and kbd hints, and text-fg-muted on hover/selected rows and on the warning-soft task card.',
  },
  {
    rule: 'aria-prohibited-attr',
    routes: ['chat-rich', 'design-system'],
    why: 'Pipeline block step dots are spans with aria-label and no role.',
  },
  {
    rule: 'label',
    routes: ['chat-rich', 'design-system'],
    why: 'Markdown task-list checkboxes (sr-only, disabled) have no label.',
  },
  {
    rule: 'scrollable-region-focusable',
    routes: ['chat-rich', 'design-system'],
    why: 'Code block scroller in chat and the ScrollArea primitive viewport are not keyboard focusable.',
  },
  {
    rule: 'list',
    routes: ['inbox'],
    why: 'The inbox <ul> holds children that are not <li>.',
  },
];

for (const theme of ['dark', 'light'] as Theme[]) {
  for (const route of routes) {
    test(`${route.name} (${theme}) has no serious a11y violations`, async ({ page }) => {
      await page.goto(`/?theme=${theme}#${route.path}`);
      await expect(page.locator('#root')).not.toBeEmpty();
      await page.waitForLoadState('networkidle');

      const disabled = known
        .filter((k) => k.routes.includes(route.name) && (k.themes ?? [theme]).includes(theme))
        .map((k) => k.rule);
      const { violations } = await new AxeBuilder({ page: page as unknown as AxePage })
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
