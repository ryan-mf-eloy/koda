import { posix, win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../decide/steps';
import type { PathFlavour } from '../paths/resolve';
import { policyContext, runFacts } from '../testing';
import { deriveCallFacts } from './call-facts';
import { scopeOf, type MachineFacts } from './policy-context';

/**
 * The §5.9 scope roots are realpathed like the path arguments they are compared with (step 3),
 * with the macOS and Windows path rules run on every CI host: the realpath is injected (a fake
 * file system), as in `paths.platforms.test.ts`. A root stored as written under a symlinked or
 * 8.3-named ancestor put the run's own output folder outside its scope (`outside_scope` instead of
 * `persistent_instructions` for `AGENTS.md`, macOS and Windows CI at b08f4cf).
 */

const enoent = () => Object.assign(new Error('missing'), { code: 'ENOENT' });

/** A POSIX file system holding `existing`, where each `links` key is a symlink to its value. */
function fakePosixFs(existing: readonly string[], links: Record<string, string>) {
  return (path: string): string => {
    let real = posix.normalize(path);
    for (const [link, target] of Object.entries(links)) {
      if (real === link || real.startsWith(`${link}/`)) real = target + real.slice(link.length);
    }
    if (!existing.includes(real)) throw enoent();
    return real;
  };
}

/** A case-insensitive Windows file system; `aliases` maps 8.3 short names to long names. */
function fakeWindowsFs(existing: readonly string[], aliases: Record<string, string>) {
  return (path: string): string => {
    const parts = win32
      .normalize(path)
      .split('\\')
      .filter((part) => part.length > 0)
      .map((part) => aliases[part.toLowerCase()] ?? part);
    const candidate = parts.length === 1 ? `${parts[0] ?? ''}\\` : parts.join('\\');
    const found = existing.find((e) => e.toLowerCase() === candidate.toLowerCase());
    if (found === undefined) throw enoent();
    return found;
  };
}

interface Platform {
  name: string;
  flavour: PathFlavour;
  outputDir: string;
  realpath: (path: string) => string;
}

const DATA = '/System/Volumes/Data';
const macos: Platform = {
  name: 'macOS (`/home` → `/System/Volumes/Data/home`)',
  flavour: 'posix',
  outputDir: '/home/u/Koda/agents/ada',
  realpath: fakePosixFs(
    ['/', '/System', '/System/Volumes', DATA, `${DATA}/home`, `${DATA}/home/u`]
      .concat([`${DATA}/home/u/Koda`, `${DATA}/home/u/Koda/agents`])
      .concat([`${DATA}/home/u/Koda/agents/ada`]),
    { '/home': `${DATA}/home` },
  ),
};

const LONG = 'C:\\Users\\runneradmin';
const windows: Platform = {
  name: 'Windows (8.3 short home)',
  flavour: 'win32',
  outputDir: 'C:\\Users\\RUNNER~1\\Koda\\agents\\ada',
  realpath: fakeWindowsFs(
    ['C:\\', 'C:\\Users', LONG, `${LONG}\\Koda`, `${LONG}\\Koda\\agents`].concat([
      `${LONG}\\Koda\\agents\\ada`,
    ]),
    { 'runner~1': 'runneradmin' },
  ),
};

function decideWrite(p: Platform, path: string) {
  const machine: MachineFacts = {
    home: '/home/u',
    caseInsensitive: true,
    denylist: () => [],
    vaultUnlocked: () => true,
    flavour: p.flavour,
    realpath: p.realpath,
  };
  const scope = scopeOf(runFacts({ outputDir: p.outputDir }), machine);
  const call = deriveCallFacts({
    toolName: 'write_file',
    classes: ['write'],
    args: { path },
    facts: undefined,
    tool: { fileTool: true },
    cwd: scope.cwd,
    shellTarget: p.flavour,
    realpath: p.realpath,
  });
  const ctx = policyContext({ mode: 'auto-edit', scope, outputDir: p.outputDir });
  return evaluate(call, ctx, { agentId: null, dynamicClasses: false });
}

describe.each([macos, windows])('scope roots are realpathed: $name (L09 §5.9)', (p) => {
  it('a plain write into the output folder is inside the scope and allowed in auto-edit', () => {
    expect(decideWrite(p, 'notes.md')).toMatchObject({ decision: 'allow' });
  });

  it('AGENTS.md asks persistent_instructions, never outside_scope', () => {
    const e = decideWrite(p, 'AGENTS.md');
    expect(e.decision).toBe('ask');
    expect(e.reasons).toContain('persistent_instructions');
    expect(e.reasons).not.toContain('outside_scope');
  });

  it('.github/workflows gains execute (§5.15) and asks in auto-edit', () => {
    const e = decideWrite(p, '.github/workflows/ci.yml');
    expect(e.classes).toContain('execute');
    expect(e).toMatchObject({ decision: 'ask', reasons: ['mode_auto-edit'] });
  });

  it('a write outside the output folder is still outside_scope', () => {
    const outside = p.flavour === 'win32' ? 'C:\\Users\\other.txt' : '/home/other.txt';
    expect(decideWrite(p, outside).reasons).toEqual(['outside_scope']);
  });
});
