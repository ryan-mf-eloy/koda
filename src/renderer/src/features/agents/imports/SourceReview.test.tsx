import { render, screen, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { initI18n } from '@/shared/i18n';
import en from '../i18n/en.json';
import ptBR from '../i18n/pt-BR.json';
import { SourceReview } from './SourceReview';

initI18n({ agents: { en, 'pt-BR': ptBR } }, 'en');
const skill = {
  name: 'run',
  title: 'Run',
  description: 'Use for tests',
  instructions: '<!-- hidden -->',
  tools: [],
  secretDetected: false,
  files: [
    {
      name: 'helper.txt',
      script: true,
      text: '<b>not HTML</b>',
      sizeBytes: 15,
      sha256: '0'.repeat(64),
    },
    { name: 'icon.png', script: false, sizeBytes: 381, sha256: '9'.repeat(64) },
  ],
};
it('L12 AC 26: requires a complete plain source review before script trust', async () => {
  const { container } = render(<SourceReview skill={skill} trusted={false} trust={vi.fn()} />);
  const checkbox = screen.getByRole('checkbox');
  expect(checkbox).toBeDisabled();
  await waitFor(() => expect(checkbox).toBeEnabled());
  expect(screen.getByText('<!-- hidden -->')).toBeVisible();
  expect(screen.getByText('<b>not HTML</b>')).toBeVisible();
  expect(container.querySelector('b')).toBeNull();
  expect(screen.getByText('381 B · SHA-256 ' + '9'.repeat(64))).toBeVisible();
});
it('keeps a sanitized source untrusted', async () => {
  render(
    <SourceReview skill={{ ...skill, secretDetected: true }} trusted={false} trust={vi.fn()} />,
  );
  await screen.findByText('<b>not HTML</b>');
  expect(screen.getByRole('checkbox')).toBeDisabled();
});
