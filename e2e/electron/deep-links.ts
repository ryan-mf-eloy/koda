import { expect, type ElectronApplication, type Page } from '@playwright/test';
import { launchAgain, rpc, supervisor } from './launch';

export async function chatTargets(app: ElectronApplication, conversationId: string, id: string) {
  await expect.poll(() => rpc(app, 'runs.get', { id })).toMatchObject({ state: 'completed' });
  const { sessionId } = await rpc<{ sessionId: string }>(app, 'runs.get', { id });
  const { items } = await rpc<{ items: { id: string }[] }>(app, 'messages.list', {
    conversationId,
  });
  const message = items[0];
  if (!message) throw new Error('Expected a saved conversation message');
  const route = '/chat/' + conversationId;
  return {
    route,
    message: route + '?message=' + message.id,
    session: route + '?session=' + sessionId,
  };
}

function openUrl(app: ElectronApplication, url: string) {
  // The OS would deliver this event on macOS. Never change this machine's protocol handler.
  return app.evaluate(({ app }, target) => {
    const event = {
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    app.emit('open-url', event, target);
    return event.defaultPrevented;
  }, url);
}

export async function verifyDeepLinks(
  app: ElectronApplication,
  page: Page,
  dataDir: string,
  profile: string,
  links: Awaited<ReturnType<typeof chatTargets>>,
) {
  const check = expect.configure({ soft: true });
  const hash = () => new URL(page.url()).hash;
  await check
    .poll(hash, { message: 'The first process receives the message URL' })
    .toBe('#' + links.message);
  const before = await supervisor(app);
  await page.evaluate(() => {
    document.documentElement.dataset.initialDocument = 'yes';
  });
  await launchAgain(app, dataDir, profile, ['koda:/' + links.session]);
  await check
    .poll(hash, { message: 'The second process selects the session' })
    .toBe('#' + links.session);
  expect.soft(await openUrl(app, 'koda:/' + links.route)).toBe(true);
  await check
    .poll(hash, { message: 'open-url returns to the conversation' })
    .toBe('#' + links.route);

  await openUrl(app, 'koda:/' + links.session + '&action=delete');
  await launchAgain(app, dataDir, profile, [
    'koda://run/delete',
    'koda:/' + links.message + '#/settings',
  ]);
  await expect(page.locator('html')).toHaveAttribute('data-initial-document', 'yes');
  expect(hash()).toBe('#' + links.route);
  expect(await supervisor(app)).toEqual(before);
  expect(app.windows()).toHaveLength(1);
}
