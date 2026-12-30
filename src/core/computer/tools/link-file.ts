import type { CDPSession, Frame } from 'playwright-core';
import * as z from 'zod';
import { KodaError } from '../../kernel';
import { pageFailed } from '../browser/errors';
import { originOf } from '../facts/domain';
import { addressOf } from './target';

/**
 * The file of a link (L23 §5.1, R5221). Chromium ignores `download` for an address of another site
 * and shows it in the tab, as a click would. So the requests of the document that has the link stop
 * here while Koda follows it: each address of the chain is judged before it is asked, and an answer
 * that is no file never becomes the document. A file always arrives as a download.
 */

const Header = z.object({ name: z.string(), value: z.string() });
const Paused = z.object({
  requestId: z.string(),
  frameId: z.string(),
  resourceType: z.string(),
  request: z.object({ url: z.string() }),
  responseStatusCode: z.int().optional(),
  responseErrorReason: z.string().optional(),
  responseHeaders: z.array(Header).optional(),
});
type Paused = z.infer<typeof Paused>;

interface Tree {
  frame: { id: string; url: string; urlFragment?: string };
  childFrames?: Tree[];
}

/** What a browser shows as a page when nobody says that it is a file. */
const PAGE = /^\s*(?:text\/html|application\/xhtml\+xml)\b/i;

const failed = (detail: string) => new KodaError('browser.download_failed', { detail });
const bare = (address: string) => address.replace(/#.*$/, '');
const hostOf = (address: string) => URL.parse(address)?.host ?? 'another address';

/** The names of the frame in this session. Out of a process of its own, the address tells it. */
async function idsOf(cdp: CDPSession, frame: Frame, own: boolean): Promise<Set<string>> {
  const { frameTree } = (await cdp.send('Page.getFrameTree')) as { frameTree: Tree };
  if (own) return new Set([frameTree.frame.id]);
  const all = (tree: Tree): Tree['frame'][] => [
    tree.frame,
    ...(tree.childFrames ?? []).flatMap(all),
  ];
  return new Set(
    all(frameTree)
      .filter(({ url }) => bare(url) === bare(frame.url()))
      .map(({ id }) => id),
  );
}

/** The session that sees the requests of a frame. One in the process of its parent has none. */
async function sessionOf(frame: Frame): Promise<{ cdp: CDPSession; own: boolean }> {
  const context = frame.page().context();
  for (let at: Frame | null = frame; at; at = at.parentFrame()) {
    const cdp = await context.newCDPSession(at).catch(() => null);
    if (cdp) return { cdp, own: at === frame };
  }
  throw pageFailed('aborted');
}

export interface Following {
  /** A file comes, or the reason why none does. */
  file: Promise<void>;
  /** Lets go of the document. What did not arrive until now never does. */
  end(): Promise<void>;
}

/** Call `end` in every case. */
export async function followLink(
  frame: Frame,
  link: {
    href: string;
    /** Throws for an address that may not be asked. */
    judge(url: string): void;
    begin(): Promise<unknown>;
  },
): Promise<Following> {
  const { cdp, own: separate } = await sessionOf(frame);
  let state: 'open' | 'done' | 'over' = 'open';
  const end = async () => {
    // Without this session a late answer would become the document.
    if (state === 'open') {
      state = 'over';
      await cdp.send('Page.stopLoading').catch(() => undefined);
    }
    await cdp.detach().catch(() => undefined);
  };
  let done: () => void = () => undefined;
  let fail: (error: unknown) => void = () => undefined;
  const file = new Promise<void>((resolve, reject) => {
    done = () => {
      state = 'done';
      resolve();
    };
    fail = reject;
  });
  file.catch(() => undefined);

  try {
    const ids = await idsOf(cdp, frame, separate);
    const site = originOf(addressOf(frame));
    const asked = (requestId: string, url: string) => {
      if (bare(url) !== bare(link.href)) {
        try {
          link.judge(url);
        } catch (error) {
          throw error instanceof KodaError && error.code === 'guardrail.denied'
            ? failed(
                `The link leads on to ${hostOf(url)}, and that was not allowed. No file was saved, and the tab stayed where it is.`,
              )
            : error;
        }
      }
      return cdp.send('Fetch.continueRequest', { requestId });
    };
    const answered = (paused: Paused) => {
      const { requestId, request, responseStatusCode: status = 0, responseHeaders = [] } = paused;
      const get = (name: string) =>
        responseHeaders.find((header) => header.name.toLowerCase() === name)?.value;
      // The next address comes back as a request of its own.
      if (status >= 300 && status < 400 && get('location') !== undefined)
        return cdp.send('Fetch.continueRequest', { requestId });
      if (paused.responseErrorReason !== undefined)
        throw failed('The site did not answer. No file was saved, and the tab stayed where it is.');
      if (status < 200 || status >= 300 || status === 204 || status === 205)
        throw failed(
          `The site answered with status ${String(status)} and gave no file. The tab stayed where it is.`,
        );
      const says = get('content-disposition') ?? '';
      const attached = /^\s*attachment\b/i.test(says);
      const own = site !== null && originOf(request.url) === site;
      if (!attached && !own && PAGE.test(get('content-type') ?? 'text/html'))
        throw failed(
          'The link leads to a page and not to a file. Nothing was saved, and the tab stayed where it is. Use browser_open or browser_click to open it.',
        );
      return cdp
        .send('Fetch.continueResponse', {
          requestId,
          responseCode: status,
          responseHeaders: [
            ...responseHeaders.filter(({ name }) => name.toLowerCase() !== 'content-disposition'),
            {
              name: 'content-disposition',
              value: attached ? says : says.replace(/^[^;]*/, 'attachment'),
            },
          ],
        })
        .then(done);
    };
    const refuse = (requestId: string, error: unknown) => {
      fail(error);
      state = 'over';
      return cdp.send('Fetch.failRequest', { requestId, errorReason: 'Aborted' });
    };
    cdp.on('Fetch.requestPaused', (event: unknown) => {
      const { data: paused } = Paused.safeParse(event);
      if (!paused) return;
      const { requestId } = paused;
      const isAnswer =
        paused.responseStatusCode !== undefined || paused.responseErrorReason !== undefined;
      const act = async () => {
        if (paused.resourceType !== 'Document' || !ids.has(paused.frameId))
          return void (await cdp.send('Fetch.continueRequest', { requestId }));
        try {
          if (state === 'over') throw failed('');
          await (isAnswer ? answered(paused) : asked(requestId, paused.request.url));
        } catch (error) {
          await refuse(requestId, error);
        }
      };
      // The session can end meanwhile, and `end` has stopped the request before.
      act().catch(() => undefined);
    });
    await cdp.send('Fetch.enable', {
      patterns: (['Request', 'Response'] as const).map((requestStage) => ({
        urlPattern: '*',
        resourceType: 'Document' as const,
        requestStage,
      })),
    });
    await link.begin();
  } catch (error) {
    await end();
    throw error;
  }
  return { file, end };
}
