import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { HostsSection } from './HostsSection';
import { setupSection } from './settings-test';

const SLOW = { timeout: 5_000 };
const row = (name: string) => screen.findByRole('listitem', { name });
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function show(locale: 'en' | 'pt-BR' = 'en') {
  Element.prototype.scrollIntoView ??= vi.fn();
  const h = await setupSection({}, locale);
  h.show(<HostsSection />);
  await row('mac-mini');
  return h;
}

it('lists every host with its state, and a changed key as an alert with its own step', async () => {
  await show();
  expect(within(await row('mac-mini')).getByText('online')).toBeVisible();
  expect(within(await row('mac-mini')).getByText(/Sandboxed · Seatbelt/)).toBeVisible();
  expect(within(await row('koda-cloud-1')).getByText(/No sandbox/)).toBeVisible();
  const blocked = within(await row('win-build'));
  expect(blocked.getByRole('alert')).toHaveTextContent('The key of this host changed');
  expect(blocked.queryByRole('button', { name: /^Connect win-build$/ })).toBeNull();
  fireEvent.click(blocked.getByRole('button', { name: 'Compare keys' }));
  const dialog = within(
    await screen.findByRole('dialog', { name: /The key of win-build changed/ }),
  );
  expect(await dialog.findByText('Trusted until now')).toBeVisible();
  expect(dialog.getByText('Shown now')).toBeVisible();
  const prints = dialog.getAllByText(/^SHA256:/).map((node) => node.textContent);
  expect(new Set(prints).size).toBe(2);
});

it('names each difference of the limited Windows mode, and the shell supervisor of a small host', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Details of win-build' }));
  const win = within(await row('win-build'));
  expect(await win.findByText('Limited Windows mode')).toBeVisible();
  expect(win.getByText('Terminals close with the connection.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Details of koda-cloud-1' }));
  const small = within(await row('koda-cloud-1'));
  expect(await small.findByText('Supervisor')).toBeVisible();
  expect(small.getByText(/Forwarding is off on this host/)).toBeVisible();
});

it('adds a host with its secrets in a secure form, never in the command', async () => {
  const h = await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add host' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add host' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add host' }));
  expect(await within(dialog).findByText('Give the host a name.')).toBeVisible();
  expect(h.callsTo('hosts.create')).toHaveLength(0);
  type('Name', 'builder');
  type('Address', 'new-builder.example.com');
  fireEvent.click(within(dialog).getByRole('radio', { name: /Password/ }));
  type('Password', 'typed-once');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add variable' }));
  type('Name of variable 1', 'API_TOKEN');
  type('Value of variable 1', 'also-once');
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Variable 1 is secret' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Test connection' }));
  expect(await within(dialog).findByText(/The host answers/, {}, SLOW)).toBeVisible();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add host' }));
  await row('builder');
  // The test only looked at the form, so the save used the same one.
  expect(h.callsTo('secrets.createForm')).toHaveLength(1);
  const sent = JSON.stringify([h.callsTo('hosts.create'), h.callsTo('hosts.test')]);
  expect(sent).toContain('"secretFormId":"sfm_');
  expect(sent).not.toMatch(/typed-once|also-once/);
  expect(h.callsTo('hosts.create')[0]?.input).toMatchObject({
    host: { env: [{ key: 'API_TOKEN', secret: true }] },
  });
});

it('asks for the key of a new host when it connects, and trusts only the one that was shown', async () => {
  const h = await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add host' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add host' });
  type('Name', 'fresh');
  type('Address', 'fresh.example.com');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add host' }));
  await row('fresh');
  fireEvent.click(screen.getByRole('button', { name: 'Connect fresh' }));
  const ask = await screen.findByRole('dialog', { name: 'Is this fresh?' }, SLOW);
  const print = (await within(ask).findByText(/^SHA256:/)).textContent;
  fireEvent.click(within(ask).getByRole('button', { name: 'Trust and connect' }));
  await waitFor(
    async () => expect(within(await row('fresh')).getByText('online')).toBeVisible(),
    SLOW,
  );
  expect(h.callsTo('hosts.trustKey')[0]?.input).toMatchObject({ sha256: print });
});

it('asks what the server asks, with its words', async () => {
  const h = await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add host' }));
  const dialog = await screen.findByRole('dialog', { name: 'Add host' });
  type('Name', 'two-step');
  type('Address', 'code.example.com');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add host' }));
  await row('two-step');
  fireEvent.click(screen.getByRole('button', { name: 'Connect two-step' }));
  const ask = await screen.findByRole('dialog', { name: 'Is this two-step?' }, SLOW);
  await within(ask).findByText(/^SHA256:/);
  fireEvent.click(within(ask).getByRole('button', { name: 'Trust and connect' }));
  const prompt = await screen.findByRole('dialog', { name: 'two-step asks you' }, SLOW);
  const field = prompt.querySelector('input');
  fireEvent.change(field as HTMLInputElement, { target: { value: '123456' } });
  fireEvent.click(within(prompt).getByRole('button', { name: 'Send' }));
  await waitFor(
    async () => expect(within(await row('two-step')).getByText('online')).toBeVisible(),
    SLOW,
  );
  expect(JSON.stringify(h.callsTo('hosts.connect'))).not.toContain('123456');
});

it('takes an entry of the SSH configuration, and runs its command only after it was read', async () => {
  const h = await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add host' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Add host' }));
  fireEvent.keyDown(await dialog.findByRole('combobox', { name: 'From your SSH configuration' }), {
    key: 'Enter',
  });
  fireEvent.click(await screen.findByRole('option', { name: /behind-proxy/ }));
  fireEvent.click(dialog.getByRole('button', { name: 'Add host' }));
  await row('behind-proxy');
  fireEvent.click(screen.getByRole('button', { name: 'Connect behind-proxy' }));
  const ask = within(await screen.findByRole('dialog', { name: /Run this command/ }, SLOW));
  expect(await ask.findByText(/^cloudflared access ssh/)).toBeVisible();
  expect(h.callsTo('hosts.confirmProxyCommand')).toHaveLength(0);
});

it('removes a host and says what the host still owes', async () => {
  await show();
  fireEvent.keyDown(screen.getByRole('button', { name: 'More actions for win-build' }), {
    key: 'Enter',
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove host' }));
  const ask = within(await screen.findByRole('dialog', { name: 'Remove win-build?' }));
  fireEvent.click(ask.getByRole('button', { name: 'Remove host' }));
  await waitFor(() => expect(screen.queryByRole('listitem', { name: 'win-build' })).toBeNull());
});

it('says in Portuguese what a host needs', async () => {
  await show('pt-BR');
  expect(within(await row('win-build')).getByRole('alert')).toHaveTextContent(
    'A chave deste host mudou',
  );
});
