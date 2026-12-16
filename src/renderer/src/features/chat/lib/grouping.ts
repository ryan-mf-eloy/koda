import type { Message } from '@/domain';

/** Consecutive messages from the same author within this window share one header. */
export const GROUP_WINDOW_MS = 5 * 60_000;

export type DayKind = 'today' | 'yesterday' | 'earlier';

export interface DaySeparatorItem {
  kind: 'day';
  key: string;
  day: DayKind;
  /** First message of the day, for labels like "Yesterday 11:12 PM". */
  at: string;
}

export interface MessageGroupItem {
  kind: 'group';
  key: string;
  author: Message['author'];
  messages: Message[];
}

interface RewoundItem {
  kind: 'rewound';
  key: string;
  messages: Message[];
}

export type TranscriptItem = DaySeparatorItem | MessageGroupItem | RewoundItem;

function authorKey(author: Message['author']): string {
  return author.kind === 'agent' ? `agent:${author.agentId}` : author.kind;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function dayKind(iso: string, now: Date = new Date()): DayKind {
  const day = startOfDay(new Date(iso));
  const today = startOfDay(now);
  if (day === today) return 'today';
  if (today - day <= 86_400_000 && today - day > 0) return 'yesterday';
  return 'earlier';
}

function joinsGroup(group: MessageGroupItem, message: Message, created: Date): boolean {
  const previous = group.messages.at(-1);
  return (
    previous !== undefined &&
    authorKey(group.author) === authorKey(message.author) &&
    created.getTime() - new Date(previous.createdAt).getTime() <= GROUP_WINDOW_MS &&
    !message.replyToId
  );
}

/**
 * Splits a transcript into day separators and author groups. A new group starts when the
 * author changes, more than five minutes pass, the day changes, or a message is a reply.
 */
export function groupMessages(
  messages: Message[],
  now: Date = new Date(),
  foldRewound = true,
): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  let lastDay: number | undefined;
  let group: MessageGroupItem | undefined;

  for (const message of messages) {
    if (foldRewound && message.branch === 'rewound') {
      const previous = items.at(-1);
      if (previous?.kind === 'rewound') previous.messages.push(message);
      else items.push({ kind: 'rewound', key: `rewound-${message.id}`, messages: [message] });
      group = undefined;
      continue;
    }
    const created = new Date(message.createdAt);
    const day = startOfDay(created);
    if (day !== lastDay) {
      items.push({
        kind: 'day',
        key: `day-${day}`,
        day: dayKind(message.createdAt, now),
        at: message.createdAt,
      });
      lastDay = day;
      group = undefined;
    }
    if (group && joinsGroup(group, message, created)) {
      group.messages.push(message);
    } else {
      group = {
        kind: 'group',
        key: `group-${message.id}`,
        author: message.author,
        messages: [message],
      };
      items.push(group);
    }
  }
  return items;
}
