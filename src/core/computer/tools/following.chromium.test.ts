import type { ServerResponse } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { installedChromium } from '../browser/chromium-fixture';
import { refOf, toolWorld, type ToolWorld } from './browser-fixture';

/** A download by a link: the address that was judged, or nothing, and never a click. Real Chromium. */
const executable = await installedChromium();
const SHOP = 'http://shop.test/';

describe.skipIf(executable === null)('following a link', { timeout: 60_000 }, () => {
  let w: ToolWorld;
  let asked: string[];
  beforeEach(async () => {
    asked = [];
    w = await toolWorld(migratedTestDb(), executable ?? '');
    for (const name of ['file', 'other'])
      w.sites[`shop.test/${name}`] = (_: unknown, reply: ServerResponse) => {
        asked.push(name);
        reply.setHeader('content-disposition', `attachment; filename="${name}.txt"`);
        reply.end(name);
      };
  });
  afterEach(() => w.close());

  /** The page says it in its title when somebody clicks. */
  const open = (script = '') => {
    w.sites['shop.test/'] = `<a id=l href="/file">Report</a><script>
      const link = document.getElementById('l');
      document.addEventListener('click', (event) => {
        if (event.isTrusted) document.title = 'clicked';
      }, true);
      ${script}</script>`;
    return w.call('browser_open', { url: SHOP });
  };
  const prepare = (page: string) => w.prepare('browser_download', { ref: refOf(page, 'Report') });

  it('L23 §5.1: a page cannot turn a download that asks for no click into one', async () => {
    // The page counts how often its link is read and answers another way at the last look.
    const page = await open(`
      let reads = 0;
      const real = Element.prototype.closest;
      Element.prototype.closest = function (selector) {
        if (selector === 'a[href]' && this === link && (reads += 1) >= 3) return null;
        return real.call(this, selector);
      };`);
    const download = await prepare(page);
    expect(download.operation.declared).toEqual(['write']);
    await download.go();
    expect(await w.page().title()).toBe('Shop');
    expect(asked).toEqual(['file']);
    expect(w.files).toHaveLength(1);
  });

  it.each([
    ['leads to another file', `link.href = '/other'`],
    ['runs a script', `link.href = 'javascript:void(0)'`],
    ['leads into the page', `link.href = '#top'`],
    ['leads nowhere', `link.removeAttribute('href')`],
    [
      'is a part of a button',
      `const b = document.createElement('button');
      link.replaceWith(b); b.append(link); link.removeAttribute('href')`,
    ],
  ])(
    'R4589: a link that %s after the question is neither followed nor clicked',
    async (_, change) => {
      const download = await prepare(await open());
      expect(download.operation.declared).toEqual(['write']);
      await w.page().evaluate(change);
      const { text, isError } = await download.go();
      expect({ text, isError }).toMatchObject({
        text: expect.stringContaining('Error browser.stale_ref') as unknown,
        isError: true,
      });
      expect(await w.page().title()).toBe('Shop');
      expect(asked).toEqual([]);
      expect(w.files).toEqual([]);
    },
  );

  it('follows only the address that was judged, however fast the page changes it', async () => {
    const page = await open();
    const judged = new Map<unknown, string>();
    for (const name of ['file', 'other']) {
      await w.page().evaluate(`link.href = '/${name}'`);
      judged.set((await prepare(page)).operation.binding, name);
    }
    await w.page().evaluate(`{ let turn = 0;
      setInterval(() => { link.href = (turn += 1) % 2 ? '/other' : '/file'; }, 1); }`);
    for (let round = 0; round < 6; round += 1) {
      const before = asked.length;
      const download = await prepare(page);
      const { isError } = await download.go();
      const name = judged.get(download.operation.binding);
      expect(name).toBeDefined();
      expect(asked.slice(before)).toEqual(isError ? [] : [name]);
      expect(await w.page().title()).toBe('Shop');
      // The answer had a new snapshot, so the refs of the first one are gone.
      if (isError) break;
    }
  });

  it('the address belongs to the question: another one asks again', async () => {
    const page = await open();
    const { operation: first } = await prepare(page);
    await w.page().evaluate(`link.href = '/other'`);
    const { operation: second } = await prepare(page);
    expect(second.target).toBe(first.target);
    expect(second.binding).not.toBe(first.binding);
  });
});
