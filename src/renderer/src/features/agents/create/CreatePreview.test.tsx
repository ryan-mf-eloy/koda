import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { initI18n } from '@/shared/i18n';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { emptyForm, type CreationForm } from '../lib/creation';
import { CreatePreview } from './CreatePreview';

initI18n({ agents: { en, 'pt-BR': ptBR } }, 'en');

const form = (changes: Partial<CreationForm> = {}): CreationForm => ({
  ...emptyForm({ seed: 's', shape: 'circle', hue: 'coral', accessory: 'none' }),
  name: 'Iris',
  role: 'Reviewer',
  ...changes,
});

const preview = () => screen.getByRole('complementary', { name: 'Live preview' });

describe('CreatePreview', () => {
  it('shows the name, role and the model line with its mark', async () => {
    const { container } = render(<CreatePreview form={form()} generating={false} />);
    expect(within(preview()).getByRole('heading', { name: 'Iris' })).toBeInTheDocument();
    expect(within(preview()).getByText('Reviewer')).toBeInTheDocument();
    expect(await within(preview()).findByText('Claude Sonnet 5.5')).toBeInTheDocument();
    const line = container.querySelector('[data-model="claude-sonnet-5-5"]');
    expect(line?.querySelector('svg')).not.toBeNull();
  });

  it('follows a model change', async () => {
    const { rerender, container } = render(<CreatePreview form={form()} generating={false} />);
    rerender(<CreatePreview form={form({ modelId: 'claude-opus-5-5' })} generating={false} />);
    expect(container.querySelector('[data-model="claude-opus-5-5"] svg')).not.toBeNull();
    expect(await within(preview()).findByText(/Claude Opus/)).toBeInTheDocument();
  });

  it('lists only the connected tools as brand icons', () => {
    const tools = form().tools.map((tool) =>
      tool.integrationId === 'slack' ? { ...tool, access: 'write' as const } : tool,
    );
    render(<CreatePreview form={form({ tools })} generating={false} />);
    const list = within(preview());
    expect(list.getByRole('img', { name: 'GitHub' })).toBeInTheDocument();
    expect(list.getByRole('img', { name: 'Slack' })).toBeInTheDocument();
    expect(list.queryByRole('img', { name: 'Linear' })).toBeNull();
  });

  it('says so when no tool is connected', () => {
    const tools = form().tools.map((tool) => ({ ...tool, access: 'off' as const }));
    render(<CreatePreview form={form({ tools })} generating={false} />);
    expect(within(preview()).getByText('None yet')).toBeInTheDocument();
    expect(within(preview()).queryByRole('img', { name: 'GitHub' })).toBeNull();
  });

  it('counts knowledge sources', () => {
    render(
      <CreatePreview
        form={form({ links: ['https://acme.dev'], files: [{ name: 'a.pdf', sizeBytes: 1 }] })}
        generating={false}
      />,
    );
    const knowledge = within(preview()).getByText('Knowledge').closest('div');
    expect(knowledge).toHaveTextContent('2');
  });
});
