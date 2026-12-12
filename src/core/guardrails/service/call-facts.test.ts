import { describe, expect, it } from 'vitest';
import { evaluate } from '../decide/steps';
import { OUT, policyContext } from '../testing';
import { deriveCallFacts } from './call-facts';

/**
 * A call decided without T's prepared facts (the native approval retry, L09 §5.8.2 item 6) gets
 * the strict reading of its args, never a wider decision (adv-m3 guardrails #3, #4).
 */

const derive = (
  toolName: string,
  classes: ('read' | 'write' | 'delete' | 'execute')[],
  args: Record<string, unknown>,
  tool: { fileTool?: boolean; persistence?: 'routine' | null } | null = null,
) =>
  deriveCallFacts({
    toolName,
    classes,
    args,
    facts: undefined,
    tool,
    cwd: OUT,
    shellTarget: 'posix',
  });

describe('call facts derived from args (adv-m3 guardrails #4)', () => {
  it('a write that names a path is a file-tool write: .git is denied, AGENTS.md asks', () => {
    const git = derive('write_file', ['write'], { path: '.git/config' });
    expect(git.fileTool).toBe(true);
    const opts = { agentId: null, dynamicClasses: false };
    expect(evaluate(git, policyContext({ mode: 'full-access' }), opts).reasons).toEqual([
      'git_internal',
    ]);
    const agents = derive('write_file', ['write'], { path: 'AGENTS.md' });
    expect(evaluate(agents, policyContext({ mode: 'auto-edit' }), opts).reasons).toContain(
      'persistent_instructions',
    );
  });

  it('the registry facts win: persistence, and file tool on or off', () => {
    expect(derive('t', ['write'], {}, { persistence: 'routine' }).persistence).toBe('routine');
    expect(derive('remote', ['write'], { path: 'x' }, { fileTool: false }).fileTool).toBe(false);
  });

  it('a recursive delete is counted, and a shell call carries its env names and cwd', () => {
    expect(
      derive('delete_path', ['write', 'delete'], { path: 'd', recursive: true }).recursiveDelete,
    ).toBe(true);
    const shell = derive('shell', ['execute'], {
      command: 'ls',
      cwd: 'sub',
      env: { PATH: '[redacted]' },
    });
    expect(shell.command).toMatchObject({ line: 'ls', env: ['PATH'], cwd: `${OUT}/sub` });
  });
});
