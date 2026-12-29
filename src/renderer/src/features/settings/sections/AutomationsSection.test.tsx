import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { usePreferences } from '@/shared/preferences';
import { AutomationsSection } from './AutomationsSection';
import { NotificationsSection } from './NotificationsSection';
import { setupSection } from './settings-test';

const saved = (h: Awaited<ReturnType<typeof setupSection>>) =>
  h.callsTo('settings.set').map(({ input }) => {
    const { key, value } = input as { key: string; value: unknown };
    return [key, value];
  });

it('shows the limits of the registry and refuses a number out of range before it is sent', async () => {
  const h = await setupSection();
  h.show(<AutomationsSection />);
  const field = await screen.findByRole('spinbutton', { name: 'Runs per hour' });
  expect(field).toHaveValue(100);
  fireEvent.change(field, { target: { value: '5' } });
  fireEvent.blur(field);
  expect(screen.getByRole('alert')).toHaveTextContent('from 10 to 300');
  expect(saved(h)).toEqual([]);
  fireEvent.change(field, { target: { value: '40' } });
  fireEvent.blur(field);
  await waitFor(() => expect(saved(h)).toEqual([['automations.maxRunsPerHour', 40]]));
});

it('takes a public https address only, and an empty one takes it away', async () => {
  const h = await setupSection();
  h.show(<AutomationsSection />);
  const field = await screen.findByRole('textbox', { name: 'Webhook address' });
  expect(screen.getByText(/only programs on this computer/)).toBeVisible();
  for (const wrong of ['http://hooks.example.com', 'https://hooks.example.com/path', 'hooks']) {
    fireEvent.change(field, { target: { value: wrong } });
    fireEvent.click(screen.getByRole('button', { name: 'Save address' }));
    expect(screen.getByRole('alert')).toHaveTextContent('starts with https://');
  }
  fireEvent.change(field, { target: { value: 'https://hooks.example.com/' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save address' }));
  await screen.findByText(/does not check that the tunnel is up/);
  fireEvent.change(field, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save address' }));
  await waitFor(() =>
    expect(saved(h)).toEqual([
      ['automations.webhookBaseUrl', 'https://hooks.example.com'],
      ['automations.webhookBaseUrl', null],
    ]),
  );
});

it('keeps the relay off with its reason and its risk, and notes what wake to run cannot do', async () => {
  const h = await setupSection();
  h.show(<AutomationsSection />);
  const relay = await screen.findByRole('switch', { name: 'Receive webhooks through the relay' });
  expect(relay).toBeDisabled();
  expect(screen.getByText(/Not available yet\..*can read the content/)).toBeVisible();
  expect(screen.getByText(/does not work on macOS and Linux yet/)).toBeVisible();
  fireEvent.click(screen.getByRole('switch', { name: 'Wake this computer to run' }));
  await waitFor(() => expect(saved(h)).toEqual([['automations.wakeToRun', true]]));
});

it('previews through the Core and says when no system can show it', async () => {
  const h = await setupSection();
  h.show(<NotificationsSection />);
  fireEvent.click(await screen.findByRole('button', { name: 'Preview: Needs you' }));
  expect(await screen.findByText(/need the Koda app on your computer/)).toHaveAttribute(
    'role',
    'status',
  );
  expect(h.callsTo('notifications.test').map(({ input }) => input)).toEqual([
    expect.objectContaining({ kind: 'needsYou' }),
  ]);
});

it.each(['en', 'pt-BR'] as const)(
  'stores "never" as null for paired devices in %s',
  async (locale) => {
    Element.prototype.scrollIntoView ??= vi.fn();
    const h = await setupSection({}, locale);
    usePreferences.setState({ locale });
    h.show(<NotificationsSection />);
    const en = locale === 'en';
    const box = await screen.findByRole('combobox', {
      name: en ? 'Tell my devices after' : 'Avisar meus dispositivos após',
    });
    expect(box).toHaveTextContent(en ? '3 minutes' : '3 minutos');
    fireEvent.keyDown(box, { key: 'Enter' });
    const list = await screen.findByRole('listbox');
    fireEvent.click(within(list).getByRole('option', { name: en ? 'Never' : 'Nunca' }));
    await waitFor(() => expect(saved(h)).toEqual([['notifications.escalateAfterMinutes', null]]));
  },
);
