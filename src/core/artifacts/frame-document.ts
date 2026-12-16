import { assets } from './frame-assets.ts';
import type { InlineTask } from './preview-task.ts';

interface NodeView {
  textContent: string | null;
  localName: string;
  getAttribute(key: string): string | null;
  setAttribute(key: string, value: string): void;
  removeAttribute(key: string): void;
  replaceWith(node: NodeView): void;
  remove(): void;
}
interface DocumentView {
  createElement(tag: string): NodeView;
  querySelectorAll(selector: string): ArrayLike<NodeView>;
  toString(): string;
}

type Assets = ReturnType<typeof assets>;

async function link(doc: DocumentView, node: NodeView, files: Assets) {
  const href = node.getAttribute('href');
  if (!href) return;
  const rel = (node.getAttribute('rel') ?? '').toLowerCase().split(/\s+/);
  if (rel.includes('stylesheet')) {
    const style = doc.createElement('style');
    const media = node.getAttribute('media');
    if (media) style.setAttribute('media', media);
    style.textContent = await files.stylesheet(href);
    node.replaceWith(style);
  } else if (rel.includes('icon')) {
    await attribute(node, 'href', files);
  } else {
    node.remove();
  }
}

async function attribute(node: NodeView, key: string, files: Assets) {
  const value = node.getAttribute(key);
  if (!value) return;
  const local = await files.media(value);
  if (local) node.setAttribute(key, local);
  else node.removeAttribute(key);
}

async function candidates(node: NodeView, files: Assets) {
  const set = node.getAttribute('srcset');
  if (!set || /^data:/i.test(set)) return;
  const local: string[] = [];
  for (const item of set.split(',')) {
    const [ref = '', descriptor] = item.trim().split(/\s+/, 2);
    const url = await files.media(ref);
    if (url) local.push(descriptor ? url + ' ' + descriptor : url);
  }
  if (local.length) node.setAttribute('srcset', local.join(', '));
  else node.removeAttribute('srcset');
}
async function script(node: NodeView, files: Assets) {
  const src = node.getAttribute('src');
  if (!src) {
    files.discover(node.textContent ?? '');
    return;
  }
  node.removeAttribute('src');
  node.textContent = await files.script(src);
}

export async function inlineDocument(input: InlineTask) {
  const { parseHTML } = await import('linkedom');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(input.bytes);
  const doc = (parseHTML(source) as unknown as { document: DocumentView }).document;
  const files = assets(input);
  const nodes = doc.querySelectorAll(
    'link,script,style,[src],[poster],[srcset],[style],[background],image[href]',
  );
  for (const node of Array.from(nodes)) {
    const style = node.getAttribute('style');
    if (style) node.setAttribute('style', await files.css(style));
    switch (node.localName) {
      case 'script':
        await script(node, files);
        break;
      case 'link':
        await link(doc, node, files);
        break;
      case 'style':
        node.textContent = await files.css(node.textContent ?? '');
        break;
      default:
        for (const key of ['src', 'poster', 'background', 'href'])
          await attribute(node, key, files);
        await candidates(node, files);
    }
  }
  return { html: doc.toString(), omitted: [...files.omitted] };
}
