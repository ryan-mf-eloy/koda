import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { onlyFakes as fakeClis } from '../../../../test/fixtures/m10-host-cli';
import { programOf, type withHostAgent } from './m10-host-agent-fixture';
import { POLL } from './m4-fixture';

/** An SSH host with a `claude` and a `codex` of its own, in the composed Core (L28 S18). */

type There = Awaited<ReturnType<ReturnType<typeof withHostAgent>>>;

export interface CliEntry {
  kind: 'claude' | 'codex';
  pid: number;
  start?: string[];
  env?: string[];
  config?: { koda?: { command: string; args: string[] } };
  settings?: { hooks?: unknown };
  session?: string;
  mode?: string;
  cwd?: string;
  turn?: string;
  thread?: { config: { mcp_servers: Record<string, unknown> }; approvalPolicy: string };
}

export const onlyFakes = (home: string) =>
  fakeClis(home, (name, script) => programOf(home, name, script));
export function cliLog(home: string): CliEntry[] {
  const file = join(home, 'cli-log');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as CliEntry);
}
/** Something that a host does while the clock of the desktop goes on in small steps. */
export async function during<T>(s: Pick<There, 't'>, work: Promise<T>): Promise<T> {
  let over = false;
  const done = work.finally(() => (over = true));
  done.catch(() => undefined);
  await expect
    .poll(() => {
      if (!over) s.t.clock.advance(50);
      return over;
    }, POLL)
    .toBe(true);
  return done;
}
