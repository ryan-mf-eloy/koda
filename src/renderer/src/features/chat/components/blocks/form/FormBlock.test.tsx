import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TooltipProvider } from '@/design-system/primitives';
import { initI18n } from '@/shared/i18n';
import type { FormBlockData } from '../types';
import { FormBlock } from './FormBlock';

initI18n({}, 'en');

const block: FormBlockData = {
  type: 'form',
  id: 'f1',
  title: 'Launch details',
  submitLabel: 'Send',
  fields: [
    { id: 'headline', kind: 'text', label: 'Headline', required: true },
    { id: 'notes', kind: 'textarea', label: 'Notes' },
    { id: 'banner', kind: 'toggle', label: 'Banner', defaultValue: true },
  ],
};

const renderForm = (onChange?: (next: FormBlockData) => void) =>
  render(
    <TooltipProvider>
      <FormBlock block={block} onChange={onChange} />
    </TooltipProvider>,
  );

describe('FormBlock', () => {
  it('blocks submit until required fields are filled, then shows a summary', () => {
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText('This field is required.')).toBeInTheDocument();
    expect(screen.getByLabelText('Headline')).toHaveFocus();

    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'Simple pricing' } });
    expect(screen.queryByText('This field is required.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(screen.getByText('Simple pricing')).toBeInTheDocument();
    expect(screen.getByText('Yes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    expect(screen.getByLabelText('Headline')).toHaveValue('Simple pricing');
  });

  it('reports submit to the parent when controlled', () => {
    const onChange = vi.fn();
    renderForm(onChange);
    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'Hi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onChange).toHaveBeenCalledWith({ ...block, submitted: true });
  });
});

describe('FormBlock answered through the Core (L06 §5.11.1, L03 §5.4)', () => {
  const secretForm: FormBlockData = {
    type: 'form',
    id: 'sfm_01',
    title: 'Deploy key',
    submitLabel: 'Send key',
    targetOrigin: 'https://api.example.com',
    requestingAgentId: 'agt_x',
    fields: [{ id: 'key', kind: 'secret', label: 'API key', required: true }],
  };
  const renderSecret = (
    onSubmit: (values: Record<string, unknown>) => Promise<boolean>,
    props = {},
  ) =>
    render(
      <TooltipProvider>
        <FormBlock block={secretForm} onSubmit={onSubmit as never} {...props} />
      </TooltipProvider>,
    );

  it('shows where a secret goes before anything is typed, and masks the input', () => {
    renderSecret(vi.fn());
    expect(screen.getByText('https://api.example.com')).toBeInTheDocument();
    expect(screen.getByLabelText(/API key/)).toHaveAttribute('type', 'password');
  });

  it('hands the values to the Core once, then shows only that a secret was sent', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    renderSecret(onSubmit);
    fireEvent.change(screen.getByLabelText(/API key/), { target: { value: 'sk-live-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send key' }));
    expect(onSubmit).toHaveBeenCalledWith({ key: 'sk-live-123' });
    await waitFor(() => expect(screen.getByText('Sent securely')).toBeInTheDocument());
    expect(document.body.textContent).not.toContain('sk-live-123');
    // An answer the Core took is final: no Edit.
    expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull();
  });

  it('keeps the form, and what was typed, when the Core refuses', async () => {
    const onSubmit = vi.fn().mockResolvedValue(false);
    renderSecret(onSubmit);
    fireEvent.change(screen.getByLabelText(/API key/), { target: { value: 'sk-live-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send key' }));
    await act(() => Promise.resolve());
    expect(screen.getByLabelText(/API key/)).toHaveValue('sk-live-123');
    expect(screen.queryByText('Sent securely')).toBeNull();
  });

  it('does not submit a request the Core cannot take an answer for yet', () => {
    const onSubmit = vi.fn();
    renderSecret(onSubmit, { unavailable: true });
    fireEvent.change(screen.getByLabelText(/API key/), { target: { value: 'x' } });
    expect(screen.getByRole('button', { name: 'Send key' })).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
