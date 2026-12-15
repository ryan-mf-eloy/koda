import type { AutoCompactSetting, ComposerSettings, Message, MessageAttachment } from '@/domain';
import type { Transcript } from '@/services';
import type { ContextAdjustments } from '../lib/context-usage';

export type Attachment = MessageAttachment;

/** What the person typed, as `sessions.send` takes it (uploads are L14's, M4). */
export interface OutgoingMessage {
  text: string;
  attachments?: Attachment[];
  replyToId?: string;
  /** Agents mentioned from outside the conversation: each joins with a quiet system line. */
  bringIn?: string[];
}

/** `steer` interrupts the head run (⌘↵); `queue` waits its turn (Enter), L06 §5.3 rule 3. */
export type Delivery = 'queue' | 'steer';

/** A queued run, shown above the composer with the text of the message that started it. */
export interface QueuedMessage {
  /** The run's id: `runs.promote` and `runs.removeQueued` take it. */
  id: string;
  text: string;
  attachmentCount: number;
}

export type ChatPhase = 'idle' | 'thinking' | 'working' | 'streaming';

/** The head run as the composer banner and the status line need it (L06 §4.1, §4.2). */
export interface ChatRun {
  id: string;
  state: Transcript['runs'][string]['state'];
  holdReason?: string;
  holdUntil?: string;
  errorCode?: string;
}

/** `unavailable`: the Core does not serve `messages.list` yet (shown as "Coming soon"). */
export type ChatLoad = 'loading' | 'ready' | 'error' | 'unavailable';

export interface ConversationChat {
  load: ChatLoad;
  /** The Core's id of the conversation (a fixture slug on the web is the screen's id). */
  coreId: string;
  /** The stored transcript the stream builds; the fields below are derived from it. */
  transcript: Transcript;
  messages: Message[];
  phase: ChatPhase;
  /** Agent producing the current reply. */
  activeAgentId?: string;
  streamingId?: string;
  /** True while a run is in front of the queue, whatever its state (paused, held, waiting…). */
  busy: boolean;
  run?: ChatRun;
  queue: QueuedMessage[];
  queuePaused: boolean;
  /** Where `sessions.events` resumes: the read point of the page the transcript started from. */
  asOf: Transcript['cursor'];
  /** Older messages exist (`messages.list` `nextCursor`). */
  nextCursor: number | null;
  loadingOlder: boolean;
  draft: string;
  replyToId?: string;
  composer: ComposerSettings;
  /** Live changes to the loaded context snapshot (new messages, compactions, setting). */
  context: ContextAdjustments;
  /** Agents brought in by an @mention after the conversation loaded. */
  joined: string[];
  /** Attachments of sent messages, kept on the web build only (the mock Core takes no uploads). */
  attachments: Record<string, Attachment[]>;
}

export interface ChatSeed {
  coreId: string;
  transcript: Transcript;
  composer: ComposerSettings;
  nextCursor: number | null;
  queuePaused: boolean;
  autoCompact?: AutoCompactSetting;
}
