import { render, screen } from '@testing-library/react';
import { initI18n } from '@/shared/i18n';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { MemoryItem } from './MemoryItem';
import { PortsItem } from './PortsItem';
import { TerminalsItem } from './TerminalsItem';

initI18n({ statusbar: { en, 'pt-BR': ptBR } }, 'en');

// Label in Name: items with text are named by their contents (plus hidden context), never by
// an aria-label that could drift from what is on screen.
describe('status bar item names', () => {
  it('names count items from the visible number', () => {
    render(
      <>
        <PortsItem
          ports={[
            { port: 5173, label: 'web' },
            { port: 9229, label: 'debug' },
          ]}
        />
        <TerminalsItem count={3} terminals={[]} />
      </>,
    );
    const ports = screen.getByRole('button', { name: '2 ports' });
    expect(ports).not.toHaveAttribute('aria-label');
    expect(screen.getByRole('button', { name: '3 terminals' })).not.toHaveAttribute('aria-label');
  });

  it('prefixes values with hidden context', () => {
    render(<MemoryItem bytes={1.2 * 1024 ** 3} processes={null} />);
    const button = screen.getByRole('button', { name: /^Memory 1\.\d GB$/ });
    expect(button).not.toHaveAttribute('aria-label');
  });
});
