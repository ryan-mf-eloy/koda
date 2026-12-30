import type { Dom, PageDom, PageState } from './in-page-dom';

/** What the Core does in a page. As in `in-page.ts`, each function stands alone and runs isolated. */

export type Written =
  | { done: true; characters: number }
  | { done: false; why: 'gone' | 'origin' | 'kind' | 'hidden' | 'frozen' | 'refused' };

/**
 * Sets the value of a field on the field itself (R5181). It uses no keyboard, so it does not matter
 * who has the focus: the value reaches this element of this document, or nothing. `field` is the
 * part of a vault entry, which the document remembers with the element.
 */
export function write(
  dom: PageDom,
  state: PageState,
  start: Dom,
  { text, origin, field }: { text: string; origin: string | null; field: string | null },
): Written {
  const page = globalThis as unknown as {
    location: { origin: string };
    Event: new (type: string, init: object) => Dom;
    InputEvent: new (type: string, init: object) => Dom;
  };
  const { field: el } = dom.entry(start);
  const type = dom.type(el);
  // These hold a value of one form, so the browser empties or changes any other text.
  const strict = /^(?:color|date|time|datetime-local|month|range|week)$/.test(type);
  const typed = /^(?:text|email|number|password|search|tel|url)$/.test(type);
  if (dom.tag(el) !== 'textarea' && !strict && !typed) return { done: false, why: 'kind' };
  const refused = (): Exclude<Written, { done: true }> | null => {
    if (!dom.here(el)) return { done: false, why: 'gone' };
    if (origin !== null && page.location.origin !== origin) return { done: false, why: 'origin' };
    const box = dom.call<{ width: number; height: number }>(el, 'getBoundingClientRect');
    const seen = dom.call<boolean>(el, 'checkVisibility', { visibilityProperty: true });
    if (!seen || box.width === 0 || box.height === 0) return { done: false, why: 'hidden' };
    if (dom.matches(el, ':disabled,[readonly],[aria-disabled=true]'))
      return { done: false, why: 'frozen' };
    return null;
  };
  const before = refused();
  if (before) return before;
  // A page expects it. Its own code runs now and can change the field.
  dom.call(el, 'focus');
  const after = refused();
  if (after) return after;
  const old = dom.get<string>(el, 'value') ?? '';
  const most = strict || type === 'number' ? -1 : (dom.get<number>(el, 'maxLength') ?? -1);
  const value = most < 0 ? text : text.slice(0, most);
  if (field !== null) {
    // Before the value, so that nothing reads the one without the other.
    state.filled.set(el, field);
    state.known = [...state.known, text];
  }
  dom.set(el, 'value', value);
  const now = dom.get<string>(el, 'value') ?? '';
  if (strict ? now !== value.trim() : now === '' && value.trim() !== '') {
    dom.set(el, 'value', old);
    return { done: false, why: 'refused' };
  }
  const tell = (event: Dom) => void dom.call(el, 'dispatchEvent', event);
  tell(
    new page.InputEvent('input', {
      bubbles: true,
      composed: true,
      inputType: 'insertReplacementText',
    }),
  );
  tell(new page.Event('change', { bubbles: true }));
  return { done: true, characters: value.length };
}

/**
 * Whether the keyboard reaches this element. `take` gives it the focus first. `select` marks all of
 * an editor, so that the next text takes the place of what is there.
 */
export function focus(
  dom: PageDom,
  _state: PageState,
  start: Dom,
  { take, select }: { take: boolean; select: boolean },
): { holds: boolean } {
  const { getSelection } = globalThis as unknown as { getSelection(): Dom | null };
  const { field, editor } = dom.entry(start);
  const el = take ? (editor ?? field) : start;
  if (take && dom.active() !== el) dom.call(el, 'focus');
  if (select) {
    const range = dom.call<Dom>(dom.doc, 'createRange');
    dom.call(range, 'selectNodeContents', field);
    const selection = getSelection();
    if (!selection) return { holds: false };
    dom.call(selection, 'removeAllRanges');
    dom.call(selection, 'addRange', range);
  }
  return { holds: dom.here(el) && dom.call<boolean>(dom.doc, 'hasFocus') && dom.active() === el };
}

/** Outside the document, so no script of the page sees the click. */
export function follow(dom: PageDom, _state: PageState, _el: Dom, { href }: { href: string }) {
  const link = dom.call<Dom>(dom.doc, 'createElement', 'a');
  dom.call(link, 'setAttribute', 'href', href);
  dom.call(link, 'setAttribute', 'download', '');
  dom.call(link, 'click');
  return { done: true };
}
