import type { ComposerSettings, Message, MessageBlock } from '@/domain';
import { useAgentLiveStore } from '@/shared/agents';
import {
  resetChatStore,
  SETTLE_MS,
  THINK_MS,
  TOKEN_MS,
  TOOL_STEP_MS,
  tokenize,
  useChatStore,
} from './chat-store';

const composer: ComposerSettings = { modelId: 'm', effort: 'medium', permissionMode: 'ask' };
const decision: MessageBlock = {
  type: 'decision',
  id: 'd1',
  title: 'Ship?',
  options: [
    { id: 'yes', label: 'Yes' },
    { id: 'no', label: 'No' },
  ],
};
const seedMessage: Message = {
  id: 'm1',
  conversationId: 'c',
  author: { kind: 'agent', agentId: 'nova' },
  createdAt: new Date().toISOString(),
  blocks: [{ type: 'text', markdown: 'Hello' }, decision],
};

const chat = () => {
  const value = useChatStore.getState().chats.c;
  if (!value) throw new Error('not seeded');
  return value;
};
const store = () => useChatStore.getState();

beforeEach(() => {
  vi.useFakeTimers();
  resetChatStore();
  store().seed('c', [seedMessage], composer);
});
afterEach(() => vi.useRealTimers());

describe('chat store', () => {
  it('brings mentioned agents in with a notice after the message', () => {
    const image = { name: 'a.png', sizeBytes: 10, mime: 'image/png', url: 'blob:a' };
    store().send(
      'c',
      { text: '@echo look', attachments: [image], bringIn: ['echo'] },
      { agentId: 'echo', text: 'Sure' },
    );
    const [sent, notice] = chat().messages.slice(-2);
    expect(sent?.attachments).toEqual([image]);
    expect(notice?.author).toEqual({ kind: 'system' });
    expect(notice?.notice).toEqual({ kind: 'agent-joined', agentId: 'echo' });
    expect(chat().joined).toEqual(['echo']);
    vi.runAllTimers();
    store().send('c', { text: '@echo again', bringIn: ['echo'] }, { agentId: 'echo', text: 'Ok' });
    expect(chat().joined).toEqual(['echo']);
    expect(chat().messages.filter((m) => m.notice)).toHaveLength(1);
  });

  it('seeds once and keeps live state on later seeds', () => {
    store().toggleReaction('c', 'm1', '👍');
    store().seed('c', [], composer);
    expect(chat().messages).toHaveLength(1);
  });

  it('sends, thinks, streams word by word and finishes', () => {
    store().send('c', { text: 'Hi there' }, { agentId: 'nova', text: 'One two three' });
    expect(chat().messages.at(-1)?.author).toEqual({ kind: 'user' });
    expect(chat().phase).toBe('thinking');
    expect(chat().activeAgentId).toBe('nova');

    vi.advanceTimersByTime(THINK_MS);
    expect(chat().phase).toBe('streaming');
    const reply = chat().messages.at(-1);
    expect(reply?.streaming).toBe(true);
    expect(reply?.blocks).toEqual([{ type: 'text', markdown: 'One ' }]);

    vi.advanceTimersByTime(TOKEN_MS * 5);
    const done = chat().messages.at(-1);
    expect(done?.streaming).toBe(false);
    expect(done?.blocks).toEqual([{ type: 'text', markdown: 'One two three' }]);
    expect(chat().phase).toBe('idle');
  });

  it('plays tool calls in a running work block before the text', () => {
    const calls = [
      { id: 'a', kind: 'read', label: 'Read', target: 'a.ts', status: 'done' },
      { id: 'b', kind: 'run', label: 'Ran', target: 'pnpm test', status: 'done' },
    ] as const;
    store().send('c', { text: 'fix' }, { agentId: 'rune', text: 'Fixed', calls: [...calls] });
    vi.advanceTimersByTime(THINK_MS);
    expect(chat().phase).toBe('working');
    let work = chat().messages.at(-1)?.blocks[0];
    expect(work?.type === 'work' && work.status).toBe('running');
    expect(work?.type === 'work' && work.calls.map((c) => c.status)).toEqual(['running']);

    vi.advanceTimersByTime(TOOL_STEP_MS * 2);
    work = chat().messages.at(-1)?.blocks[0];
    expect(work?.type === 'work' && work.status).toBe('done');
    expect(chat().phase).toBe('streaming');
    vi.advanceTimersByTime(TOKEN_MS * 3);
    expect(chat().phase).toBe('idle');
  });

  it('drives the replying agent in the live store at every phase', () => {
    const live = () => useAgentLiveStore.getState().live['rune'];
    const calls = [
      { id: 'a', kind: 'read', label: 'Read', target: 'a.ts', status: 'done' },
      { id: 'b', kind: 'run', label: 'Ran', target: 'pnpm test', status: 'done' },
    ] as const;
    store().send('c', { text: 'fix' }, { agentId: 'rune', text: 'Fixed it', calls: [...calls] });
    expect(live()).toEqual({ mood: 'thinking', activity: null });
    vi.advanceTimersByTime(THINK_MS);
    expect(live()).toEqual({ mood: 'working', activity: 'Read a.ts' });
    vi.advanceTimersByTime(TOOL_STEP_MS);
    expect(live()).toEqual({ mood: 'working', activity: 'Ran pnpm test' });
    vi.advanceTimersByTime(TOOL_STEP_MS);
    expect(live()).toEqual({ mood: 'speaking', activity: null });
    vi.advanceTimersByTime(TOKEN_MS * 3);
    expect(chat().phase).toBe('idle');
    // Settles gracefully instead of jumping back to the stored (possibly busy) mood.
    expect(live()).toEqual({ mood: 'success', activity: null });
    vi.advanceTimersByTime(SETTLE_MS);
    expect(live()).toEqual({ mood: 'idle', activity: null });
  });

  it('does not let a finished reply overwrite what came next', () => {
    const live = () => useAgentLiveStore.getState().live['rune'];
    store().send('c', { text: 'fix' }, { agentId: 'rune', text: 'Ok' });
    vi.advanceTimersByTime(THINK_MS + TOKEN_MS * 2);
    expect(live()?.mood).toBe('success');
    const long = Array.from({ length: 80 }, () => 'word').join(' ');
    store().send('c', { text: 'again' }, { agentId: 'rune', text: long });
    vi.advanceTimersByTime(SETTLE_MS);
    expect(live()?.mood).toBe('speaking');
  });

  it('rests the agent when a reply is stopped', () => {
    store().send('c', { text: 'hi' }, { agentId: 'nova', text: 'A long answer' });
    vi.advanceTimersByTime(THINK_MS);
    expect(useAgentLiveStore.getState().live['nova']?.mood).toBe('speaking');
    store().stop('c');
    expect(useAgentLiveStore.getState().live['nova']).toEqual({ mood: 'idle', activity: null });
  });

  it('queues messages while busy and sends them when the reply ends', () => {
    store().send('c', { text: 'first' }, { agentId: 'nova', text: 'A' });
    store().send('c', { text: 'second' }, { agentId: 'nova', text: 'B' });
    expect(chat().queue).toHaveLength(1);
    const userTexts = () =>
      chat()
        .messages.filter((m) => m.author.kind === 'user')
        .map((m) => (m.blocks[0]?.type === 'text' ? m.blocks[0].markdown : ''));
    expect(userTexts()).toEqual(['first']);

    vi.advanceTimersByTime(THINK_MS + TOKEN_MS * 2);
    expect(chat().queue).toHaveLength(0);
    expect(userTexts()).toEqual(['first', 'second']);
    expect(chat().phase).toBe('thinking');
  });

  it('removes a queued message', () => {
    store().send('c', { text: 'first' }, { agentId: 'nova', text: 'A' });
    store().send('c', { text: 'second' }, { agentId: 'nova', text: 'B' });
    const queued = chat().queue[0];
    if (queued) store().removeQueued('c', queued.id);
    expect(chat().queue).toEqual([]);
  });

  it('stops mid-stream and keeps the partial text', () => {
    store().send('c', { text: 'go' }, { agentId: 'nova', text: 'alpha beta gamma delta' });
    vi.advanceTimersByTime(THINK_MS + TOKEN_MS);
    store().stop('c');
    const reply = chat().messages.at(-1);
    expect(reply?.streaming).toBe(false);
    expect(reply?.blocks).toEqual([{ type: 'text', markdown: 'alpha beta ' }]);
    expect(chat().phase).toBe('idle');
    vi.advanceTimersByTime(10_000);
    expect(chat().messages.at(-1)?.blocks).toEqual([{ type: 'text', markdown: 'alpha beta ' }]);
  });

  it('resolves a decision through updateBlock', () => {
    store().updateBlock('c', 'm1', 1, { ...decision, resolvedOptionId: 'yes' } as MessageBlock);
    const block = chat().messages[0]?.blocks[1];
    expect(block?.type === 'decision' && block.resolvedOptionId).toBe('yes');
  });

  it('toggles reactions', () => {
    store().toggleReaction('c', 'm1', '👍');
    expect(chat().messages[0]?.reactions).toEqual([{ emoji: '👍', count: 1, mine: true }]);
    store().toggleReaction('c', 'm1', '👍');
    expect(chat().messages[0]?.reactions).toEqual([]);
  });

  it('adds to and removes from a reaction others made', () => {
    store().updateBlock('c', 'm1', 0, { type: 'text', markdown: 'Hello' });
    useChatStore.setState((s) => ({
      chats: {
        ...s.chats,
        c: {
          ...chat(),
          messages: [{ ...seedMessage, reactions: [{ emoji: '🎉', count: 2, mine: false }] }],
        },
      },
    }));
    store().toggleReaction('c', 'm1', '🎉');
    expect(chat().messages[0]?.reactions).toEqual([{ emoji: '🎉', count: 3, mine: true }]);
    store().toggleReaction('c', 'm1', '🎉');
    expect(chat().messages[0]?.reactions).toEqual([{ emoji: '🎉', count: 2, mine: false }]);
  });

  it('retries an agent message by regenerating it', () => {
    store().retry('c', 'm1', { agentId: 'nova', text: 'Again' });
    expect(chat().messages).toHaveLength(0);
    vi.advanceTimersByTime(THINK_MS + TOKEN_MS * 2);
    expect(chat().messages.at(-1)?.blocks).toEqual([{ type: 'text', markdown: 'Again' }]);
  });
});

describe('tokenize', () => {
  it('keeps whitespace so streamed text rebuilds exactly', () => {
    const text = 'Hello,  world.\n\nNext line';
    expect(tokenize(text).join('')).toBe(text);
  });
});

describe('context adjustments', () => {
  beforeEach(() => {
    resetChatStore();
    useChatStore.getState().seed('c', [seedMessage], composer);
  });

  it('records the setting, compactions and clears', () => {
    const store = useChatStore.getState();
    expect(chat().context).toEqual({ baseCount: 1 });
    store.setAutoCompact('c', 0.75);
    store.compactContext('c', 9_000);
    expect(chat().context).toEqual({ autoCompactAt: 0.75, messageTokens: 9_000, baseCount: 1 });
    store.clear('c');
    expect(chat().context).toEqual({ autoCompactAt: 0.75, messageTokens: 0, baseCount: 0 });
  });
});
