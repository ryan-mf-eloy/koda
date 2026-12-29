/** What the person reads about a call of a device before they say yes (L24 §3.4, L09 §5.8). */

export interface CardRow {
  readonly labelKey: string;
  readonly value: string;
}
export interface CardDeps {
  redact(text: string): string;
  /** The name of the thing that an id points at. */
  nameOf(id: string): string | undefined;
}

const MAX_ROWS = 14;
const MAX_VALUE = 600;
/** A `sensitive` procedure shows only these. What else came is named and not shown. */
const SHOWN: Readonly<Record<string, readonly string[]>> = {
  'knowledge.addRepo': ['agentId', 'source', 'ref'],
  'code.dispatchWorkflow': ['repoId', 'workflow', 'ref'],
  'eventSubscriptions.register': ['source', 'accountId', 'resource', 'registration'],
  'code.createTerminal': ['repoId', 'worktreeId', 'cwd'],
  'code.restartTerminal': ['id'],
  'code.writeTerminal': ['id'],
};

/** An address can hold a name and a password, and a token in its query. */
function bare(text: string): string {
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? URL.parse(text) : null;
  return url ? `${url.protocol}//${url.host}${url.pathname}` : text;
}

export function cardOf(
  call: { path: string; input: unknown; sensitive: boolean; device: string },
  deps: CardDeps,
): CardRow[] {
  const allowed = call.sensitive ? (SHOWN[call.path] ?? []) : undefined;
  const hidden: string[] = [];
  let shortened = false;
  const say = (value: unknown): string => {
    if (typeof value === 'string') {
      const name = deps.nameOf(value);
      return name === undefined ? bare(value) : `${name} (${value})`;
    }
    return JSON.stringify(value, (_key, one: unknown) =>
      typeof one === 'string' ? bare(one) : one,
    );
  };
  const cut = (text: string): string => {
    if (text.length <= MAX_VALUE) return text;
    shortened = true;
    return `${text.slice(0, MAX_VALUE)}…`;
  };
  const fields = Object.entries(typeof call.input === 'object' && call.input ? call.input : {});
  const inputs: CardRow[] = [];
  for (const [name, value] of fields) {
    if (value === undefined || name === 'idempotencyKey') continue;
    if (allowed && !allowed.includes(name)) hidden.push(name);
    else if (inputs.length >= MAX_ROWS) hidden.push(name);
    else inputs.push(row('input', cut(deps.redact(`${name}: ${say(value)}`))));
  }
  return [
    row('device', deps.redact(call.device)),
    row('action', call.path),
    ...inputs,
    ...(hidden.length > 0 ? [row('hidden', cut(hidden.join(', ')))] : []),
    ...(shortened ? [row('truncated', 'true')] : []),
  ];
}

/** Literals, so the check of message keys finds them. */
const LABELS = {
  device: 'approval.remote.device',
  action: 'approval.remote.action',
  input: 'approval.remote.input',
  bytes: 'approval.remote.bytes',
  hidden: 'approval.remote.hidden',
  truncated: 'approval.remote.truncated',
} as const;
export const row = (label: keyof typeof LABELS, value: string): CardRow => ({
  labelKey: LABELS[label],
  value,
});
