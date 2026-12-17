import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect } from 'vitest';
import { readQuery, toProviderView } from '@/services';
import { ConnectionCard } from '../components/ConnectionCard';
import { installed, runtimeScreen } from './runtime-test';

it('L04 §9.5: an accepted flag enables the account tab, changing tabs never changes credentials', async () => {
  const h = runtimeScreen({ 'runtimes.list': () => [installed] });
  const row = (await readQuery('providers.list', {})).find(
    (item) => item.brand === 'openai' && !item.removable,
  );
  if (!row) throw new Error('No OpenAI seed');
  h.show(<ConnectionCard provider={toProviderView(row)} />);
  const subscription = () => screen.getByRole('radio', { name: /Subscription/ });
  await waitFor(() => expect(subscription()).toBeEnabled());
  const user = userEvent.setup();
  await user.click(subscription());
  expect(screen.getByRole('button', { name: 'Add account' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Reveal key' })).toBeNull();
  await user.click(screen.getByRole('radio', { name: 'API key' }));
  expect(screen.queryByRole('button', { name: 'Add account' })).toBeNull();
  expect(h.callsTo('providers.setDefaultCredential')).toHaveLength(0);
  expect(h.callsTo('profile.get')).toHaveLength(0);
});
