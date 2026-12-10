import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { MessageBlock, MessageBlockType } from '@/domain';
import { TooltipProvider } from '@/design-system/primitives';
import { services } from '@/services';
import { initI18n } from '@/shared/i18n';
import { BlockRenderer } from './BlockRenderer';

initI18n({}, 'en');

const allTypes: MessageBlockType[] = [
  'text',
  'code',
  'diff',
  'images',
  'audio',
  'link',
  'links',
  'file',
  'table',
  'chart',
  'cards',
  'list',
  'stats',
  'decision',
  'form',
  'task',
  'pull-request',
  'ci',
  'issue',
  'artifact',
  'sources',
  'memory',
  'error',
  'work',
  'worker',
  'plan',
];

let blocks: MessageBlock[] = [];

beforeAll(async () => {
  blocks = (await services.chat.messages('dm-rune')).flatMap((message) => message.blocks);
});

function renderBlock(block: MessageBlock) {
  return render(
    <MemoryRouter>
      <TooltipProvider>
        <BlockRenderer block={block} context={{ conversationId: 'dm-rune', agentId: 'rune' }} />
      </TooltipProvider>
    </MemoryRouter>,
  );
}

describe('BlockRenderer', () => {
  it('the dm-rune showcase covers every block type', () => {
    const covered = new Set(blocks.map((block) => block.type));
    expect(allTypes.filter((type) => !covered.has(type))).toEqual([]);
  });

  it.each(allTypes)('renders a %s block without crashing', async (type) => {
    const block = blocks.find((candidate) => candidate.type === type)!;
    const { container } = renderBlock(block);
    await act(async () => {});
    expect(container.firstChild).not.toBeNull();
  });

  it('shows a quiet unavailable card for a missing task', async () => {
    renderBlock({ type: 'task', taskId: 'task-missing' });
    await waitFor(() =>
      expect(screen.getByText(/task-missing is unavailable/)).toBeInTheDocument(),
    );
  });

  it('expands a work row to its tool calls', async () => {
    const work = blocks.find((block) => block.type === 'work' && block.status === 'done')!;
    renderBlock(work);
    expect(screen.queryByText('src/config/pricing.ts')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Worked for 38s/ }));
    await waitFor(() => expect(screen.getByText('src/config/pricing.ts')).toBeInTheDocument());
  });
});
