import { expect, test } from './fixtures';
import { textReply, toolCall } from './model';
import { goTo, pair, ready, say } from './phone';

/** The routes that a phone reaches from its sidebar. `/settings/**` is looked at by its owner. */
const PAGES = [
  ...['/home', '/inbox', '/tasks', '/tasks/workflow', '/automations', '/reports', '/code'],
  ...['/agents', '/agents/new', '/agents/skills', '/agents/ID', '/agents/ID?section=memory'],
  ...['/agents/ID?section=artifacts', '/integrations', '/providers'],
];

/** What stands out of the window on the right and cannot be scrolled to. */
const outside = () =>
  [...document.querySelectorAll('main *, header *')]
    .filter((one) => {
      const { width, left, right } = one.getBoundingClientRect();
      if (width === 0 || left >= innerWidth || right <= innerWidth + 1) return false;
      for (let up = one.parentElement; up; up = up.parentElement)
        if (/auto|scroll/.test(getComputedStyle(up).overflowX)) return false;
      return true;
    })
    .map((one) => `${one.outerHTML.slice(0, 200)}`);

test('L24 §9: every page of the sidebar fits a phone of 390 px', async ({
  page,
  direct: { first, home },
}) => {
  await pair(page, first.client);
  home.replies.push(
    toolCall('write_file', { path: 'a-long-name-of-a-note.md', content: '# Note\n' }),
    textReply(['Written.']),
  );
  await say(page, first.conversationId, 'Write the note');
  await expect(page.getByRole('button', { name: 'Allow once' }).first()).toBeVisible();
  expect(await page.evaluate(outside)).toEqual([]);
  for (const route of PAGES) {
    const to = route.replace('ID', first.agent.id);
    await goTo(page, to);
    await ready(page);
    await expect(page.locator('main [aria-busy="true"], main [role="status"][aria-label^="Loading"]')).toHaveCount(0); // prettier-ignore
    expect(page.url()).toContain(`#${to}`);
    // A list that comes later first has its grey bars.
    await expect.poll(() => page.evaluate(outside), { message: route }).toEqual([]);
  }
});
