export interface InstructionVersion {
  id: 'current' | 'previous' | 'first';
  text: string;
  at: string;
}

const DAY_MS = 86_400_000;

/** Three mock versions: the saved text, the same without its last section, and the first line. */
export function instructionVersions(current: string, createdAt: string): InstructionVersion[] {
  const sections = current.split(/\n(?=# )/);
  const previous = sections.length > 1 ? sections.slice(0, -1).join('\n') : current;
  const first = sections[0] ?? current;
  const created = new Date(createdAt).getTime();
  return [
    { id: 'current', text: current, at: new Date(Date.now() - 2 * DAY_MS).toISOString() },
    { id: 'previous', text: previous, at: new Date(Date.now() - 9 * DAY_MS).toISOString() },
    { id: 'first', text: first, at: new Date(created).toISOString() },
  ];
}
