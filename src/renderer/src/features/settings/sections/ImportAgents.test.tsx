import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { it, expect } from 'vitest';
import { runCommand } from '@/services';
import { wrapClient } from '@/services/data/test-harness';
import { setupSection } from './settings-test';
import { PrivacySection } from './PrivacySection';
import { AgentImportReviewProvider, type ReviewProps } from './AgentImportReviewProvider';

function TestReview({ review, onClose }: ReviewProps) {
  return (
    <button
      onClick={async () => {
        await runCommand('agents.importDiscard', { importId: review.importId });
        onClose();
      }}
    >
      Discard {review.name}
    </button>
  );
}

async function archive() {
  const h = await setupSection();
  h.core.state.files.offer({ name: 'workspace.zip', bytes: new Uint8Array() });
  const { grants } = (await h.client.app.pickGrants({ kind: 'file' })).value;
  const destination = grants[0];
  if (!destination) throw new Error('Missing destination');
  await h.client.storage.export({ destination, includeWorkspaceFiles: false });
  return h;
}
const panel = (
  <AgentImportReviewProvider Review={TestReview}>
    <PrivacySection />
  </AgentImportReviewProvider>
);
const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
it('stages an explicit selection with private reviews in the inspecting window only', async () => {
  const h = await archive();
  const people = (await h.client.agents.list({})).items;
  const [a, b] = people;
  if (!a || !b) throw new Error('Missing agents');
  h.show(panel);
  await click('Add agents');
  const d = await screen.findByRole('dialog');
  const stage = within(d).getByRole('button', { name: 'Prepare reviews' });
  expect(stage).toBeDisabled();
  for (const person of [a, b])
    fireEvent.click(within(d).getByRole('checkbox', { name: person.name }));
  expect(within(d).getByRole('checkbox', { name: 'Memories' })).not.toBeChecked();
  fireEvent.click(within(d).getByRole('checkbox', { name: 'Conversations' }));
  fireEvent.click(stage);
  await screen.findByRole('button', { name: 'Discard ' + a.name });
  expect(h.callsTo('storage.importAgents')[0]?.input).toMatchObject({
    agentIds: [a.id, b.id],
    include: { memory: false, knowledgeFiles: false, conversations: true },
  });
  expect(h.callsTo('jobs.watch')).toHaveLength(1);
  expect((await h.client.agents.importReviews({})).items).toHaveLength(2);
  expect((await h.core.connect().agents.importReviews({})).items).toHaveLength(0);
  await click('Discard ' + a.name);
  await click('Discard ' + b.name);
  await waitFor(async () =>
    expect((await h.client.agents.importReviews({})).items).toHaveLength(0),
  );
  expect(h.callsTo('agents.importCommit')).toHaveLength(0);
  expect((await h.client.agents.list({})).items).toHaveLength(people.length);
});
it('keeps an expired or rejected archive from staging or replacing a workspace', async () => {
  const h = await setupSection({
    client: (core) =>
      wrapClient(core.client, (path, call) =>
        path === 'storage.inspectImport'
          ? async () => {
              throw new Error('invalid archive');
            }
          : call,
      ),
  });
  h.core.state.files.offer({ name: 'wrong.zip', bytes: new Uint8Array() });
  h.show(panel);
  await click('Add agents');
  await screen.findByText(/couldn’t open this archive/i);
  expect(h.callsTo('storage.importAgents')).toHaveLength(0);
  expect(h.callsTo('storage.import')).toHaveLength(0);
  expect(screen.getByRole('button', { name: 'Add agents' })).toBeEnabled();
});
it('resumes only pending reviews for this window on returning to the page', async () => {
  const h = await archive();
  const { grants } = (await h.client.app.pickGrants({ kind: 'file' })).value;
  const file = grants[0];
  if (!file) throw new Error('Missing file');
  const { value: source } = await h.client.storage.inspectImport({ archive: file });
  const selected = source.agents[0];
  if (!selected) throw new Error('Missing agent');
  await h.client.storage.importAgents({ archiveId: source.archiveId, agentIds: [selected.id] });
  h.show(panel);
  await click(/Review pending agents/);
  await click('Discard ' + selected.name);
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /Review pending agents/ })).not.toBeInTheDocument(),
  );
});

it('restores focus to the file chooser after cancelling a staged selection', async () => {
  const h = await archive();
  h.show(panel);
  const trigger = await screen.findByRole('button', { name: 'Add agents' });
  trigger.focus();
  fireEvent.click(trigger);
  fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(h.callsTo('storage.importAgents')).toHaveLength(0);
});
