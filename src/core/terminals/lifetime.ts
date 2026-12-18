import type { TerminalDeps } from './ports';
import type { ProcessHandle, PtyControl } from '../workspace';
import type { CancelTimer } from '../kernel';
import { terminalOutput } from './output';
import type { terminalRows } from './rows';
import type { TerminalView } from '@koda/contracts/entities/terminals';

export function runPty(
  d: TerminalDeps,
  rows: ReturnType<typeof terminalRows>,
  view: TerminalView,
  proc: ProcessHandle,
  pty: PtyControl,
  onText: (s: string) => void,
) {
  const { id } = view;
  // An exited PTY must stop accepting input even while its last screen is still draining.
  const input = new AbortController();
  const endInput = () => input.abort();
  void proc.exited.then(endInput, endInput);
  const output = terminalOutput(d.clock, pty, d.redactor);
  let checkpoint: CancelTimer | undefined,
    writing = Promise.resolve();
  let stopped = false;
  function save() {
    checkpoint = undefined;
    if (view.kind === 'signin') return;
    writing = writing
      .then(async () => {
        const screen = await output.snapshot(
          Math.max(0, 2000 - (rows.current(id)?.rows ?? view.rows)),
        );
        if (screen.data) await rows.save(id, screen.data);
      })
      .catch(() => {
        /* A full disk must not leave the terminal running after exit. */
      });
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    endInput();
    output.unblock();
    proc.kill('SIGKILL');
  }
  async function drain() {
    try {
      for await (const chunk of proc.output) {
        const data = Buffer.from(chunk).toString();
        output.push(data);
        onText(data);
        if (view.kind !== 'signin' && !checkpoint) checkpoint = d.clock.setTimer(3000, save);
      }
      const status = await proc.exited;
      return stopped ? null : status.exitCode;
    } catch {
      stop();
      return null;
    }
  }
  async function finish() {
    const code = await drain();
    checkpoint?.();
    save();
    await writing;
    pty.dispose?.();
    output.finish(code);
    rows.transition(id, 'exited', code);
    return code;
  }
  return { proc, pty, stop, output, input: input.signal, exited: finish() };
}
