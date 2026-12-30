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

/** With an element as `root`, the keyboard reaches this one and no other. With a document, nothing. */
export function guard(dom: PageDom, state: PageState, root: Dom, { ms }: { ms: number }) {
  const { performance, addEventListener } = globalThis as unknown as {
    performance: { now(): number };
    addEventListener(type: string, listener: (event: PageEvent) => void, options: object): void;
  };
  const only = root.nodeType === 9 ? [] : [root];
  const { editor } = only.length > 0 ? dom.entry(root) : { editor: null };
  if (editor) only.push(editor);
  state.guard = { until: performance.now() + ms, only, caught: false };
  if (state.guards) return { armed: true };
  state.guards = true;
  const KEYS = ['keydown', 'keypress', 'keyup', 'beforeinput'];
  const POINTER = [
    ...['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend'],
    ...['click', 'auxclick', 'dblclick', 'contextmenu'],
  ];
  const refuse = (event: PageEvent) => {
    const { guard: now } = state;
    // It ends by itself, so a document that was not told of the end is not deaf for ever.
    if (!now || !event.isTrusted || performance.now() > now.until) return;
    if (now.only.length > 0) {
      const [at] = event.composedPath();
      const editor = now.only[1];
      if (POINTER.includes(event.type) || (at && now.only.includes(at))) return;
      if (editor && at && dom.call<boolean>(editor, 'contains', at)) return;
    }
    // The end of a key that began where it should says nothing about the action.
    if (/^(?:pointerdown|mousedown|touchstart|keydown|beforeinput)$/.test(event.type))
      now.caught = true;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  for (const type of [...KEYS, ...POINTER])
    addEventListener(type, refuse, { capture: true, passive: false });
  return { armed: true };
}

export function unguard(_dom: PageDom, state: PageState) {
  const caught = state.guard?.caught ?? false;
  state.guard = null;
  return { caught };
}
