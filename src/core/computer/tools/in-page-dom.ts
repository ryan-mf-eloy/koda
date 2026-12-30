/**
 * What the code inside a page shares. It runs in the isolated world of a document: the page has the
 * same nodes there and none of the same JavaScript, so a changed prototype of the page is not in it.
 * Names in the markup are, because `<img name=activeElement>` answers for `document.activeElement` in
 * every world. So each reading goes through the prototype and never through the node itself.
 */

/** A node of the page. The Core has no types of a browser, so each reading names what it expects. */
export interface Dom {
  readonly nodeType: number;
}

export interface PageDom {
  doc: Dom;
  /** A property as the prototype of the node defines it. */
  get<T>(node: Dom, name: string): T | undefined;
  call<T>(node: Dom, name: string, ...args: unknown[]): T;
  tag(el: Dom): string;
  type(el: Dom): string;
  attr(el: Dom, name: string): string | null;
  matches(el: Dom, selector: string): boolean;
  closest(el: Dom, selector: string): Dom | null;
  all(root: Dom, selector: string): Dom[];
  /** The element is in this document, and not in another one that it was moved to. */
  here(el: Dom): boolean;
  /** The element with the focus, also inside a component. An `iframe` stands for its document. */
  active(): Dom | null;
  /** The field of a label. Any other element stands for itself. */
  field(el: Dom): Dom;
  /** A field that somebody types into. */
  isText(el: Dom): boolean;
  /** Whether nobody but the person should read the value. */
  isSecret(el: Dom): boolean;
}

/** What the isolated world of one document remembers. It ends with the document. */
export interface PageState {
  /** No other document has it, and the page cannot read it. */
  token: string;
}

export function pageState(): PageState {
  const { crypto } = globalThis as unknown as {
    crypto: { getRandomValues(into: Uint32Array): Uint32Array };
  };
  return { token: Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-') };
}

export function pageDom(): PageDom {
  const { document: doc } = globalThis as unknown as { document: Dom };
  const get = <T>(node: Dom, name: string): T | undefined => {
    let from = Object.getPrototypeOf(node) as object | null;
    for (; from; from = Object.getPrototypeOf(from) as object | null) {
      const found = Object.getOwnPropertyDescriptor(from, name);
      if (found) return (found.get ? found.get.call(node) : found.value) as T;
    }
    return undefined;
  };
  const call = <T>(node: Dom, name: string, ...args: unknown[]): T => {
    const method = get<(...args: unknown[]) => T>(node, name);
    if (typeof method !== 'function') throw new TypeError('no such method');
    return method.apply(node, args);
  };
  const tag = (el: Dom) => (get<string>(el, 'tagName') ?? '').toLowerCase();
  const attr = (el: Dom, name: string) =>
    el.nodeType === 1 ? call<string | null>(el, 'getAttribute', name) : null;
  const type = (el: Dom) =>
    /^(?:input|button)$/.test(tag(el)) ? (get<string>(el, 'type') ?? '').toLowerCase() : '';
  const active = () => {
    let el = get<Dom | null>(doc, 'activeElement') ?? null;
    for (;;) {
      const root: Dom | null | undefined = el && get<Dom | null>(el, 'shadowRoot');
      const inner: Dom | null | undefined = root && get<Dom | null>(root, 'activeElement');
      if (!inner) break;
      el = inner;
    }
    return el ?? get<Dom | null>(doc, 'body') ?? get<Dom | null>(doc, 'documentElement') ?? null;
  };
  return {
    doc,
    get,
    call,
    tag,
    type,
    attr,
    matches: (el, selector) => call<boolean>(el, 'matches', selector),
    closest: (el, selector) => call<Dom | null>(el, 'closest', selector),
    all: (root, selector) => Array.from(call<ArrayLike<Dom>>(root, 'querySelectorAll', selector)),
    here: (el) => get<boolean>(el, 'isConnected') === true && get(el, 'ownerDocument') === doc,
    active,
    field(el) {
      const label = tag(el) === 'label' ? el : null;
      return (label && get<Dom | null>(label, 'control')) ?? el;
    },
    isText: (el) =>
      tag(el) === 'textarea' ||
      (tag(el) === 'input' &&
        !/^(?:button|submit|reset|image|checkbox|radio|file|range|color)$/.test(type(el))) ||
      get<boolean>(el, 'isContentEditable') === true,
    isSecret: (el) =>
      type(el) === 'password' ||
      /(?:^|\s)(?:current-password|new-password|one-time-code|cc-number|cc-csc)(?:\s|$)/i.test(
        attr(el, 'autocomplete') ?? '',
      ),
  };
}
