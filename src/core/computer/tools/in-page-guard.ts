import type { Dom, PageDom, PageState } from './in-page-dom';

/**
 * While Koda clicks or types, a document can refuse what was not meant for it (R5182). The page can
 * move the focus or show another frame between the last look and the event, and only the document that
 * gets the event knows. It runs in the isolated world, where no page can take the listener away.
 */

interface PageEvent {
  type: string;
  isTrusted: boolean;
  composedPath(): Dom[];
  preventDefault(): void;
  stopImmediatePropagation(): void;
}

/** What stays in the document between two actions. */
export interface PageGuard {
  /** Listens, whatever took the listeners away before. */
  arm(): void;
  /** Whether it still listens. */
  whole(): boolean;
}

/** With an element as `root`, the keyboard reaches this one and no other. With a document, nothing. */
export function guard(dom: PageDom, state: PageState, root: Dom, { ms }: { ms: number }) {
  const page = globalThis as unknown as {
    performance: { now(): number };
    addEventListener(type: string, listener: (event: PageEvent) => void, options: object): void;
    dispatchEvent(event: object): void;
    Event: new (type: string) => object;
    MutationObserver: new (work: () => void) => {
      observe(node: Dom, options: object): void;
      disconnect(): void;
    };
  };
  const make = (): PageGuard => {
    const KEYS = ['keydown', 'keypress', 'keyup', 'beforeinput'];
    const POINTER = [
      ...['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend'],
      ...['click', 'auxclick', 'dblclick', 'contextmenu'],
    ];
    const on = () => state.guard !== null && page.performance.now() <= state.guard.until;
    const refuse = (event: PageEvent) => {
      const { guard: now } = state;
      // It ends by itself, so a document that was not told of the end is not deaf for ever.
      if (!now || !event.isTrusted || !on()) return;
      if (now.only.length > 0) {
        const [at] = event.composedPath();
        const editor = now.only[1];
        if (POINTER.includes(event.type) || (at && now.only.includes(at))) return;
        if (editor && at && dom.call<boolean>(editor, 'contains', at)) return;
      }
      // The end of a key that began where it should says nothing about the action.
      if (/^(?:pointerdown|mousedown|touchstart|keydown|keypress|beforeinput)$/.test(event.type))
        now.caught = true;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    // Nobody else knows this name, so only the listener below hears the question.
    const question = `koda-${state.token}`;
    let heard = false;
    const hear = () => void (heard = true);
    // The same listener counts once, however often it is added.
    const listen = () => {
      for (const type of [...KEYS, ...POINTER])
        page.addEventListener(type, refuse, { capture: true, passive: false });
      page.addEventListener(question, hear, { capture: true });
    };
    // `document.open()` takes the listeners of the window and the nodes of the document. This one
    // stays, and it runs before the next event can come.
    const reopened = new page.MutationObserver(() => {
      if (on()) listen();
      else reopened.disconnect();
    });
    return {
      arm() {
        listen();
        reopened.observe(dom.doc, { childList: true });
      },
      whole() {
        heard = false;
        page.dispatchEvent(new page.Event(question));
        return heard;
      },
    };
  };
  const only = root.nodeType === 9 ? [] : [root];
  const { editor } = only.length > 0 ? dom.entry(root) : { editor: null };
  if (editor) only.push(editor);
  state.guard = { until: page.performance.now() + ms, only, caught: false };
  state.guards ??= make();
  state.guards.arm();
  return { armed: true };
}

/** A document that cannot show that it listened all the time counts as one that was reached. */
export function unguard(_dom: PageDom, state: PageState) {
  const caught = state.guard !== null && (state.guard.caught || !state.guards?.whole());
  state.guard = null;
  return { caught };
}
