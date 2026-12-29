/**
 * What runs inside the page. Each function stands alone, because the browser gets its text. The page
 * can lie here as it can in the name of a button, so the frame and its address never come from here.
 */

/** The few parts of a document that are read. The Core has no types of a browser. */
export interface Dom {
  tagName: string;
  type?: string;
  value?: unknown;
  id: string;
  innerText?: string;
  textContent: string | null;
  labels?: ArrayLike<Dom> | null;
  control?: Dom | null;
  form?: Dom | null;
  elements?: ArrayLike<Dom>;
  shadowRoot?: { activeElement: Dom | null } | null;
  ownerDocument: {
    baseURI: string;
    body: Dom | null;
    activeElement: Dom | null;
    getElementById(id: string): Dom | null;
  };
  getAttribute(name: string): string | null;
  closest(selector: string): Dom | null;
  matches(selector: string): boolean;
  querySelectorAll(selector: string): ArrayLike<Dom>;
  cloneNode(deep: boolean): Dom;
  remove(): void;
  outerHTML: string;
}

export interface ElementReading {
  tag: string;
  type: string;
  texts: string[];
  /** The address that the element leads to by itself. */
  href: string | null;
  /** A click sends the form. Without it only Enter does. */
  submits: boolean;
  form: { action: string; method: string; button: string } | null;
  secret: boolean;
  /** The document as a whole: nothing has the focus. */
  body: boolean;
}

export function readElement(start: Dom): ElementReading {
  const ACTS =
    'button,a[href],input,select,textarea,summary,option,label,[role=button],[role=link],' +
    '[role=menuitem],[role=tab],[role=checkbox],[role=switch],[role=radio],[role=option],[onclick]';
  const clean = (text: string | null | undefined) =>
    (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const list = (from: ArrayLike<Dom> | null | undefined) => Array.from(from ?? []);
  const doc = start.ownerDocument;
  const near = start.closest(ACTS) ?? start;
  const el = near.tagName === 'LABEL' && near.control ? near.control : near;
  const tag = el.tagName.toLowerCase();
  const type = String(tag === 'input' || tag === 'button' ? (el.type ?? '') : '').toLowerCase();
  const presses = /^(?:submit|image|button|reset)$/.test(type);
  const texts: string[] = [];
  const say = (text: string | null | undefined) => {
    const shown = clean(text);
    if (shown !== '' && !texts.includes(shown)) texts.push(shown);
  };
  for (const one of start === el ? [el] : [el, near, start]) {
    for (const id of (one.getAttribute('aria-labelledby') ?? '').split(/\s+/))
      if (id !== '') say(doc.getElementById(id)?.textContent);
    say(one.getAttribute('aria-label'));
    for (const label of list(one.labels)) say(label.innerText ?? label.textContent);
    if (one.tagName === 'INPUT' && presses) say(typeof one.value === 'string' ? one.value : '');
    // What somebody typed is no name.
    const typed = one.closest('[contenteditable]:not([contenteditable=false])') !== null;
    if (!typed && !/^(?:INPUT|TEXTAREA|SELECT|BODY|HTML)$/.test(one.tagName)) say(one.innerText);
    say(one.getAttribute('alt'));
    for (const picture of list(one.querySelectorAll('img[alt],svg[aria-label],svg title')))
      say(picture.getAttribute('alt') ?? picture.getAttribute('aria-label') ?? picture.textContent);
    say(one.getAttribute('title'));
    say(one.getAttribute('placeholder'));
  }
  const form = el.form ?? null;
  const submits = form !== null && (type === 'submit' || type === 'image');
  const sender = submits
    ? el
    : (list(form?.elements).find(
        (one) =>
          /^(?:BUTTON|INPUT)$/.test(one.tagName) && /^(?:submit|image)$/.test(String(one.type)),
      ) ?? null);
  const full = (address: string | null) => {
    try {
      return new URL(address ?? '', doc.baseURI).href;
    } catch {
      return '';
    }
  };
  const button = sender
    ? clean(
        sender.getAttribute('aria-label') ??
          (sender.tagName === 'INPUT' ? String(sender.value ?? '') : sender.innerText),
      )
    : '';
  const attribute = (name: string) =>
    sender?.getAttribute(`form${name}`) ?? form?.getAttribute(name) ?? null;
  const link = el.closest('a[href]');
  return {
    tag,
    type,
    texts: texts.slice(0, 12),
    href: link ? full(link.getAttribute('href')) : null,
    submits,
    form: form
      ? {
          action: full(attribute('action')),
          method: clean(attribute('method')).toLowerCase(),
          button,
        }
      : null,
    secret:
      type === 'password' ||
      /(?:^|\s)(?:current-password|new-password|one-time-code|cc-number|cc-csc)(?:\s|$)/.test(
        el.getAttribute('autocomplete') ?? '',
      ),
    body: el === doc.body || tag === 'html',
  };
}

/** Whether nobody but the person should read the value. */
export function isSecretField(el: Dom): boolean {
  return (
    String(el.type ?? '').toLowerCase() === 'password' ||
    /(?:^|\s)(?:current-password|new-password|one-time-code|cc-number|cc-csc)(?:\s|$)/.test(
      el.getAttribute('autocomplete') ?? '',
    )
  );
}

/** The element with the focus, also inside a component. An `iframe` stands for its document. */
export function focusedElement(): Dom | null {
  const doc = (globalThis as unknown as { document: Dom['ownerDocument'] }).document;
  let el = doc.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el ?? doc.body;
}

/** The markup of a part without what a person does not read and without what somebody typed. */
export function readableHtml(el: Dom, max: number): { html: string; cut: boolean } {
  const copy = el.cloneNode(true);
  const drop =
    'script,style,noscript,template,iframe,object,embed,svg,canvas,input,textarea,select,[hidden],[aria-hidden=true]';
  for (const part of Array.from(copy.querySelectorAll(drop))) part.remove();
  const html = copy.outerHTML;
  return { html: html.slice(0, max), cut: html.length > max };
}
