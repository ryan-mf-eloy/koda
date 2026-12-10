import { fireEvent, render, screen } from '@testing-library/react';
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
