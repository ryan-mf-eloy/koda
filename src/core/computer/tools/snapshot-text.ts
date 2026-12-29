import { estimateTokens } from '../../tools';

/**
 * The ARIA snapshot of the browser as text for the model (L23 §3.2). Each node has a line of its own,
 * such as `- button "Search" [ref=e3]`. Only what stands outside the name of a node is markup, so a
 * page cannot write a reference or an attribute.
 */

export interface SnapshotNode {
  indent: number;
  role: string;
  name: string;
  ref: string | null;
  /** The line up to its attributes, and what follows them: `:`, `: value` or nothing. */
  head: string;
  rest: string;
}

const NODE = /^( *)- ('?)([a-z]+)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)\2(:.*)?$/;

export function readNode(line: string): SnapshotNode | null {
  const match = NODE.exec(line);
  if (!match) return null;
  const [, spaces = '', quote = '', role = '', name, attributes = '', rest = ''] = match;
  const ref = / \[ref=((?:f\d+)?e\d+)\]/.exec(attributes)?.[1] ?? null;
  return {
    indent: spaces.length,
    role,
    name: name === undefined ? '' : unquoted(name, quote !== ''),
    ref,
    head: line.slice(0, line.length - rest.length),
    rest,
  };
}

function unquoted(name: string, inQuotes: boolean): string {
  try {
    return String(JSON.parse(inQuotes ? name.replaceAll("''", "'") : name));
  } catch {
    return name.slice(1, -1);
  }
}

export interface Shaped {
  text: string;
  /** The references of this snapshot, each with its role and its name. */
  refs: Map<string, { role: string; name: string }>;
  leftOut: number;
}

const HIDDEN = '[hidden]';

/**
 * `prefix` marks the references of this snapshot, so that one of an older snapshot is known. The
 * value of each node in `secret` is hidden. The cut is between two nodes.
 */
export function shapeSnapshot(
  raw: string,
  options: { prefix: string; secret: ReadonlySet<string>; maxTokens: number },
): Shaped {
  const refs: Shaped['refs'] = new Map();
  const lines: string[] = [];
  let tokens = 0;
  let leftOut = 0;
  let hiding = -1;
  for (const line of raw.split('\n')) {
    if (line.trim() === '') continue;
    const node = readNode(line);
    const indent = /^ */.exec(line)?.[0].length ?? 0;
    if (hiding >= 0 && indent <= hiding) hiding = -1;
    // The value of a field with a hint is a line of its own below it.
    let shown = hiding >= 0 ? line.replace(/^( *- text:).*$/, `$1 ${HIDDEN}`) : line;
    if (node?.ref) {
      const secret = options.secret.has(node.ref);
      if (secret) hiding = node.indent;
      const head = node.head.replace(
        new RegExp(`\\[ref=${node.ref}\\](?!.*\\[ref=${node.ref}\\])`),
        `[ref=${options.prefix}${node.ref}]`,
      );
      shown = head + (secret && node.rest.length > 1 ? `: ${HIDDEN}` : node.rest);
    }
    tokens += estimateTokens(`${shown}\n`);
    if (leftOut > 0 || tokens > options.maxTokens) {
      if (node) leftOut += 1;
      continue;
    }
    if (node?.ref) refs.set(node.ref, { role: node.role, name: node.name });
    lines.push(shown);
  }
  if (leftOut > 0)
    lines.push(
      `[${String(leftOut)} more elements left out. Call browser_extract with the ref of a part to read it, or browser_scroll.]`,
    );
  return { text: lines.join('\n'), refs, leftOut };
}

/** The fields with a value, whose kind only the page knows. */
export function valueRefs(raw: string): string[] {
  const nodes = raw.split('\n').map(readNode);
  return nodes.flatMap((node) =>
    node?.ref && /^(?:textbox|searchbox|combobox|spinbutton|generic)$/.test(node.role) && node.rest
      ? [node.ref]
      : [],
  );
}
