import { expect, type Page } from '@playwright/test';
import { rpc } from '../../e2e/electron/launch';
import { percentile, record } from '../../test/fixtures/perf-record';
import { LONG_CONVERSATION } from '../seed/spec';
import { go } from './probe';
import { test } from './window';

const ROUTES = [
  'inbox',
  'tasks',
  'agents',
  'automations',
  'integrations',
  'providers',
  'code',
  'settings',
];
const settle = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** From the change of the address to the first new frame, and to the mark of the app. */
async function visit(page: Page, route: string): Promise<{ first: number; content: number }> {
  return page.evaluate(async (to) => {
    const main = document.querySelector('main');
    if (!main) throw new Error('no page');
    let changed = false;
    const observer = new MutationObserver(() => (changed = true));
    observer.observe(main, { subtree: true, childList: true });
    const start = performance.now();
    const first = await kodaProbe.until(
      () => void (location.hash = `#/${to}`),
      () => changed,
    );
    observer.disconnect();
    const mark = () =>
      performance.getEntriesByName(`route:/${to}`).findLast((entry) => entry.startTime > start);
    await kodaProbe.until(
      () => undefined,
      () => mark() !== undefined,
    );
    return { first, content: (mark()?.startTime ?? Number.NaN) - start };
  }, route);
}

test('B5: a screen with and without its data', async ({ desk }) => {
  const { page } = await desk.launch(desk.place());
  const empty: { first: number; content: number }[] = [];
  const cached: number[] = [];
  for (let round = 0; round < 3; round++) {
    await page.reload();
    await page.waitForFunction(() => performance.getEntriesByName('interactive').length > 0);
    await settle(1_000);
    for (const route of ROUTES) empty.push(await visit(page, route));
    for (const route of ROUTES) cached.push((await visit(page, route)).content);
  }
  record('B5.cached', percentile(cached, 0.95), cached.length, { median: percentile(cached, 0.5) });
  record(
    'B5.skeleton',
    percentile(
      empty.map(({ first }) => first),
      0.95,
    ),
    empty.length,
  );
  record(
    'B5.content',
    percentile(
      empty.map(({ content }) => content),
      0.95,
    ),
    empty.length,
  );
});

test('B8, B9, B10: the conversation with 10,000 messages', async ({ desk }) => {
  const { app, page } = await desk.launch(desk.place());
  await settle(5_000);
  const memory = () =>
    app.evaluate(
      ({ app: electron }) =>
        (electron.getAppMetrics().find(({ type }) => type === 'Tab')?.memory.workingSetSize ?? 0) /
        1_024,
    );
  const before = await memory();
  const { items } = await rpc<{ items: { ord: number; text?: string; id: string }[] }>(
    app,
    'messages.list',
    { conversationId: LONG_CONVERSATION, limit: 1 },
  );
  expect(items).toHaveLength(1);
  const paints: number[] = [];
  let pages = 0;
  const open = async () => {
    const result = await page.evaluate(async (id) => {
      kodaProbe.calls.length = 0;
      const ms = await kodaProbe.until(
        () => void (location.hash = `#/chat/${id}`),
        () => document.querySelectorAll('main [role="log"] [data-message-id]').length > 0,
      );
      return { ms, calls: [...kodaProbe.calls] };
    }, LONG_CONVERSATION);
    paints.push(result.ms);
    return result.calls.filter((path) => /messages[/.]list/.test(path)).length;
  };
  for (let n = 0; n < 20; n++) {
    // A reload empties the cache of the window, so each opening is a first one.
    await page.reload();
    await page.waitForFunction(() => performance.getEntriesByName('interactive').length > 0);
    await settle(500);
    pages = Math.max(pages, await open());
  }
  record('B8.pages', pages, paints.length);
  record('B8.paint', percentile(paints, 0.95), paints.length, { median: percentile(paints, 0.5) });
  await settle(3_000);
  record('B10.memory', Math.max(0, (await memory()) - before), 1);

  const scroll = await page.evaluate(async () => {
    const log = document.querySelector('main [role="log"]');
    const view = log?.closest<HTMLElement>('[data-radix-scroll-area-viewport]');
    if (!log || !view) throw new Error('no transcript');
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    let most = 0;
    const count = () => (most = Math.max(most, log.querySelectorAll('*').length));
    // To the top first: every older page is read on the way.
    const until = performance.now() + 240_000;
    for (let still = 0; still < 90 && performance.now() < until;) {
      const height = view.scrollHeight;
      view.scrollTop = 0;
      await frame();
      count();
      still = view.scrollTop === 0 && view.scrollHeight === height ? still + 1 : 0;
    }
    kodaProbe.gaps.length = 0;
    kodaProbe.follow(true);
    while (
      view.scrollTop + view.clientHeight < view.scrollHeight - 2 &&
      performance.now() < until + 120_000
    ) {
      view.scrollTop += 4_000;
      await frame();
      count();
    }
    kodaProbe.follow(false);
    return { most, gaps: kodaProbe.gaps, height: view.scrollHeight };
  });
  record('B9.nodes', scroll.most, scroll.gaps.length, { height: scroll.height });
  record('B9.frame', percentile(scroll.gaps, 0.95), scroll.gaps.length);
});

test('B16, B17: quick search and the report of 90 days', async ({ desk }) => {
  const { page } = await desk.launch(desk.place());
  await settle(5_000);
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.locator('[cmdk-input]');
  await expect(input).toBeVisible();
  const times: number[] = [];
  for (const word of ['review', 'release', 'budget', 'report', 'design']) {
    await input.fill('');
    await settle(300);
    for (let length = 2; length <= word.length; length++) {
      const text = word.slice(0, length);
      times.push(
        await page.evaluate(async (value) => {
          const field = document.querySelector<HTMLInputElement>('[cmdk-input]');
          const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          const list = document.querySelector('[cmdk-list]');
          if (!field || !set || !list) throw new Error('no search');
          let calls = kodaProbe.calls.length;
          let changed = false;
          const observer = new MutationObserver(() => (changed = true));
          observer.observe(list, { subtree: true, childList: true, characterData: true });
          const asked = () =>
            kodaProbe.calls.slice(calls).some((path) => /search[/.]query/.test(path));
          const ms = await kodaProbe.until(
            () => {
              calls = kodaProbe.calls.length;
              set.call(field, value);
              field.dispatchEvent(new Event('input', { bubbles: true }));
            },
            () => {
              // What changed before the question is the answer of the window itself.
              if (!asked()) changed = false;
              return changed && list.querySelector('[data-skeleton]') === null;
            },
          );
          observer.disconnect();
          return ms;
        }, text),
      );
      await settle(150);
    }
  }
  record('B16.paint', percentile(times, 0.95), times.length, { median: percentile(times, 0.5) });
  await page.keyboard.press('Escape');

  const charts: number[] = [];
  for (let n = 0; n < 20; n++) {
    await page.reload();
    await page.waitForFunction(() => performance.getEntriesByName('interactive').length > 0);
    await go(page, '#/reports');
    const quarter = page
      .getByRole('radio', { name: /90/ })
      .or(page.getByRole('button', { name: /90/ }));
    await expect(quarter.first()).toBeVisible();
    await expect(page.locator('main [aria-busy="false"] svg').first()).toBeVisible();
    charts.push(
      await quarter.first().evaluate(async (button: HTMLElement) => {
        const calls = kodaProbe.calls.length;
        return kodaProbe.until(
          () => button.click(),
          () =>
            kodaProbe.calls.slice(calls).some((path) => /reports[/.]usage/.test(path)) &&
            document.querySelector('main [aria-busy="false"] svg') !== null,
        );
      }),
    );
  }
  record('B17.paint', percentile(charts, 0.95), charts.length, { median: percentile(charts, 0.5) });
});
