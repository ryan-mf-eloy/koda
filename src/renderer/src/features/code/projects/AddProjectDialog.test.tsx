import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { AddProjectDialog } from './AddProjectDialog';

const { pick, run } = vi.hoisted(() => ({ pick: vi.fn(), run: vi.fn() }));
vi.mock('@/services', () => ({
  useDataLayer: () => ({ target: 'desktop' }),
  pickGrants: pick,
  useCommand: (path: string) => ({ run: (input: unknown) => run(path, input), state: 'idle' }),
  legacyEntityId: (id: string) => id,
}));
beforeEach(() => vi.resetAllMocks());

it('L20 AC 4: cancellation and failed registration never report a new project', async () => {
  const close = vi.fn();
  pick.mockResolvedValueOnce([]).mockResolvedValueOnce(['grant']);
  run.mockResolvedValueOnce(undefined);
  render(
    <MemoryRouter>
      <AddProjectDialog onClose={close} />
    </MemoryRouter>,
  );
  const submit = screen.getByRole('button', { name: 'projects.choose' });
  fireEvent.click(submit);
  await waitFor(() => expect(submit).not.toBeDisabled());
  expect(run).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(run).toHaveBeenCalledWith('code.addProject', { path: 'grant' }));
  expect(close).not.toHaveBeenCalled();
});

it('L20 AC 4: clone uses the fresh destination grant and the typed remote URL', async () => {
  const close = vi.fn();
  pick.mockResolvedValueOnce(['destination']);
  run.mockResolvedValueOnce({ id: 'repo' });
  render(
    <MemoryRouter>
      <AddProjectDialog onClose={close} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('projects.clone'));
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'https://example.invalid/project.git' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'projects.destination' }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(run).toHaveBeenCalledWith('code.addProject', {
    cloneUrl: 'https://example.invalid/project.git',
    into: 'destination',
  });
});
