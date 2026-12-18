import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, it, expect, vi } from 'vitest';
import { TooltipProvider } from '@/design-system/primitives';
import { DataLayerProvider, type OutputOf } from '@/services';
import type { TerminalView } from '@/services/code';
import { codePeer, exampleRepo } from '@/services/data/code-test-peer';
import { fixtureId, type Harness } from '@/services/data/test-harness';
import { TerminalSessions } from './TerminalPage';
import { RuntimeTerminal } from './RuntimeTerminal';
import { TerminalPane } from './TerminalPane';
import * as restartHook from '../hooks/use-restart-terminal';
import * as grants from '../hooks/use-end-input-grant';

const display = vi.hoisted(() => ({
  cols: 124,
  write: vi.fn(),
  clear: vi.fn(),
  dispose: vi.fn(),
  type: (_data: string) => {},
}));
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    options: { disableStdin: boolean };
    cols = 80;
    rows = 24;
    constructor(options: { disableStdin: boolean }) {
      this.options = options;
    }
    open() {}
    loadAddon() {}
    focus() {}
    reset() {}
    clear = display.clear;
    dispose = display.dispose;
    write(text: string, done: () => void) {
      display.write(text);
      done();
    }
    resize(cols: number, rows: number) {
      this.cols = cols;
      this.rows = rows;
    }
    onData(callback: (data: string) => void) {
      display.type = callback;
      return { dispose: vi.fn() };
    }
  },
}));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    proposeDimensions() {
      return { cols: display.cols, rows: 22 };
    }
  },
}));

const worktree = exampleRepo.worktrees[0]!;
const session: TerminalView = {
  id: fixtureId('trm', 'one'),
  title: 'shell',
  kind: 'user',
  worktreeId: worktree.id,
  cwd: 'project',
  shell: 'zsh',
  state: 'running',
  exitCode: null,
  cols: 80,
  rows: 24,
  generation: 4,
};
const retire: Array<() => void> = [];
type TerminalStream = OutputOf<'code.attachTerminal'>;
type TerminalFrame =
  TerminalStream extends AsyncGenerator<infer Frame, unknown, void> ? Frame : never;
function streams() {
  const iterator: AsyncGenerator<TerminalFrame, unknown, void> = (async function* () {
    yield {
      type: 'snapshot' as const,
      cursor: 6,
      value: { kind: 'snapshot' as const, seq: 6, data: 'screen' },
    };
    yield {
      type: 'items' as const,
      cursor: 7,
      items: [{ kind: 'output' as const, seq: 7, data: 'next' }],
    };
    await new Promise<void>((resolve) => retire.push(resolve));
  })();
  // The loopback consumes the public generator interface. The transport owns the nominal client class.
  return iterator as TerminalStream;
}
let peer: Harness;
afterEach(() => {
  peer?.layer.dispose();
  peer?.core.dispose();
  retire.splice(0).forEach((f) => f());
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <DataLayerProvider layer={peer.layer}>
      <MemoryRouter>
        <TooltipProvider>{children}</TooltipProvider>
      </MemoryRouter>
    </DataLayerProvider>
  );
}
function ok() {
  return { value: { ok: true as const }, changeSeq: 1 };
}

it('L20 AC 17: restores the PTY, fits it, writes only user data, clears locally and asks before close', async () => {
  const calls: unknown[] = [];
  let sessions = [session];
  peer = codePeer({
    listTerminals: async () => sessions,
    attachTerminal: async (input) => {
      calls.push(input);
      return streams();
    },
    writeTerminal: async (input) => {
      calls.push(input);
      return ok();
    },
    closeTerminal: async (input) => {
      calls.push(input);
      sessions = [];
      return ok();
    },
    resizeTerminal: async (input) => {
      calls.push(input);
      return ok();
    },
  });
  const page = render(<TerminalSessions worktree={worktree} />, { wrapper: Wrapper });
  await waitFor(() => expect(display.write).toHaveBeenCalledWith('next'));
  expect(calls).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: session.id, generation: 4 }),
      expect.objectContaining({ id: session.id, cols: 124, rows: 22 }),
    ]),
  );
  await act(async () => {
    display.type('manual');
  });
  await waitFor(() => expect(calls).toContainEqual({ id: session.id, data: 'manual' }));
  fireEvent.click(screen.getByRole('button', { name: 'terminal.clear' }));
  expect(display.clear).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'terminal.close' }));
  const dialog = await screen.findByRole('dialog');
  expect(screen.getAllByText(session.title)).not.toHaveLength(0);
  fireEvent.click(within(dialog).getByRole('button', { name: 'common:actions.close' }));
  await screen.findByText('terminal.empty');
  page.unmount();
  expect(display.dispose).toHaveBeenCalledOnce();
});

it('L20 AC 38: opens only the specified sign-in PTY and never submits the installer prefill', async () => {
  const writes = vi.fn();
  const login = {
    ...session,
    id: fixtureId('trm', 'signin'),
    kind: 'signin' as const,
    title: 'Login',
  };
  const attached: string[] = [];
  peer = codePeer({
    listTerminals: async () => [session, login],
    attachTerminal: async ({ id }) => {
      attached.push(id);
      return streams();
    },
    writeTerminal: async (input) => {
      writes(input);
      return ok();
    },
    resizeTerminal: async () => ok(),
  });
  const close = vi.fn();
  const view = render(<RuntimeTerminal terminalId={session.id} onClose={close} />, {
    wrapper: Wrapper,
  });
  await screen.findByText('terminal.missing');
  expect(attached).toEqual([]);
  view.rerender(<RuntimeTerminal terminalId={login.id} onClose={close} />);
  await waitFor(() => expect(display.write).toHaveBeenCalledWith('screen'));
  expect(attached).toEqual([login.id]);
  expect(writes).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'terminal.restart' })).toBeNull();
  view.unmount();
  expect(close).not.toHaveBeenCalled();
});

it('L20 AC 20,29: a lost host accepts no keystrokes and only an exited user terminal can restart', async () => {
  const writes = vi.fn();
  const restart = vi.fn(async () => session);
  const stop = vi.fn(async () => ({ ended: 1 }));
  vi.spyOn(restartHook, 'useRestartTerminal').mockReturnValue({
    run: restart,
    state: 'idle',
    error: undefined,
  });
  vi.spyOn(grants, 'useEndInputGrant').mockReturnValue({
    run: stop,
    state: 'idle',
    error: undefined,
  });
  const device = {
    deviceId: fixtureId('dev', 'one'),
    deviceName: 'Tablet',
    until: '2100-10-20T00:00:00Z',
  };
  const refresh = vi.fn(async () => undefined);
  const hostId = fixtureId('hst', 'remote');
  peer = codePeer({
    listHosts: async () => [{ id: hostId, name: 'Demo host', status: 'offline', kind: 'ssh' }],
    attachTerminal: async () => streams(),
    writeTerminal: async (input) => {
      writes(input);
      return ok();
    },
    resizeTerminal: async () => ok(),
  });
  const pane = (state: TerminalView['state'], kind: TerminalView['kind'] = 'user') => (
    <TerminalPane
      session={{ ...session, hostId, kind, state, remoteInput: [device] }}
      active
      refresh={refresh}
    />
  );
  const page = render(pane('lost'), { wrapper: Wrapper });
  await waitFor(() => expect(display.write).toHaveBeenCalledWith('next'));
  await screen.findByText('terminal.reconnectHost');
  display.type('stay local');
  expect(writes).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'terminal.stop' }));
  await waitFor(() => expect(stop).toHaveBeenCalledWith({ terminalId: session.id }));
  expect(screen.queryByRole('button', { name: 'terminal.restart' })).toBeNull();
  page.rerender(pane('exited', 'setup'));
  expect(screen.queryByRole('button', { name: 'terminal.restart' })).toBeNull();
  page.rerender(pane('exited'));
  fireEvent.click(screen.getByRole('button', { name: 'terminal.restart' }));
  await waitFor(() => expect(restart).toHaveBeenCalledWith({ id: session.id }));
});

it('L20 §9.7: opens a requested script session only in its worktree and keeps the second pane independent', async () => {
  const script: TerminalView = {
    ...session,
    id: fixtureId('trm', 'script'),
    title: 'setup step',
    kind: 'setup',
  };
  const other = {
    ...session,
    id: fixtureId('trm', 'other'),
    title: 'elsewhere',
    worktreeId: fixtureId('wtr', 'other'),
  };
  const attached: string[] = [];
  peer = codePeer({
    listTerminals: async () => [session, script, other],
    attachTerminal: async ({ id }) => {
      attached.push(id);
      return streams();
    },
    resizeTerminal: async () => ok(),
  });
  const view = render(
    <DataLayerProvider layer={peer.layer}>
      <MemoryRouter initialEntries={['/?terminal=' + script.id]}>
        <TooltipProvider>
          <TerminalSessions worktree={worktree} />
        </TooltipProvider>
      </MemoryRouter>
    </DataLayerProvider>,
  );
  await waitFor(() => expect(attached).toEqual([script.id]));
  expect(screen.queryByText('elsewhere')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'terminal.split' }));
  await waitFor(() => expect(attached).toEqual([script.id, session.id]));
  fireEvent.click(screen.getByRole('button', { name: 'terminal.split' }));
  await waitFor(() => expect(display.dispose).toHaveBeenCalledOnce());
  view.unmount();
  expect(display.dispose).toHaveBeenCalledTimes(2);
});

it('L20 §9.7: creation and rename refresh the worktree list and never fabricate a session', async () => {
  let sessions: TerminalView[] = [];
  const calls: unknown[] = [];
  peer = codePeer({
    listTerminals: async () => sessions,
    createTerminal: async (input) => {
      calls.push(input);
      sessions = [session];
      return { value: session, changeSeq: 1 };
    },
    renameTerminal: async (input) => {
      calls.push(input);
      sessions = [{ ...session, title: input.title }];
      return ok();
    },
    attachTerminal: async () => streams(),
    resizeTerminal: async () => ok(),
  });
  render(<TerminalSessions worktree={worktree} />, { wrapper: Wrapper });
  fireEvent.click(await screen.findByText('terminal.empty'));
  fireEvent.click(await screen.findByRole('button', { name: 'terminal.rename' }));
  const field = await screen.findByRole('textbox', { name: 'terminal.rename' });
  fireEvent.change(field, { target: { value: 'new name' } });
  fireEvent.submit(field);
  await screen.findByRole('button', { name: 'new name' });
  expect(calls).toMatchObject([
    { worktreeId: worktree.id, cols: 80, rows: 24 },
    { id: session.id, title: 'new name' },
  ]);
});

it('L20 §9.7: returning to the original size while resize is pending does not leave the shell wider than the pane', async () => {
  const { openScreen } = await import('./xterm-screen');
  let measure = () => {};
  let release = () => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const widths: number[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        measure = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const handle = openScreen(
    document.createElement('div'),
    { cols: 80, rows: 24 },
    { writable: false, active: false, resizable: true, scrollback: 2000 },
    {
      write: async () => true,
      attach: () => () => {},
      fail: vi.fn(),
      status: vi.fn(),
      resize: async ({ cols }) => {
        widths.push(cols);
        if (cols === 156) await hold;
        return true;
      },
    },
  );
  try {
    await Promise.resolve();
    display.cols = 156;
    measure();
    display.cols = 134;
    measure();
    display.cols = 124;
    measure();
    expect(widths).toEqual([124, 156]);
    release();
    await vi.waitFor(() => expect(widths).toEqual([124, 156, 124]), { timeout: 250 });
  } finally {
    release();
    handle.dispose();
    display.cols = 124;
    vi.unstubAllGlobals();
  }
});
