import type { Dom, PageDom, PageState } from './in-page-dom';

/** What the Core does in a page. As in `in-page.ts`, each function stands alone and runs isolated. */

/** Outside the document, so no script of the page sees the click. */
export function follow(dom: PageDom, _state: PageState, _el: Dom, { href }: { href: string }) {
  const link = dom.call<Dom>(dom.doc, 'createElement', 'a');
  dom.call(link, 'setAttribute', 'href', href);
  dom.call(link, 'setAttribute', 'download', '');
  dom.call(link, 'click');
  return { done: true };
}
