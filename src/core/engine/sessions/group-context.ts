import type { WriteTx } from '../../db';
import type { EngineCtx } from '../runs/context';
import type { CancelTimer } from '../../kernel';
import type { BridgeUpdate } from './delivery-input';

const MAX_UPDATES = 20;
const MAX_CHARS = 8000;
const LIFETIME = 24 * 60 * 60 * 1000;

interface Update {
  message_id: string;
  sender_id: string;
  sender_name: string;
  text: string;
  received_at: number;
}

function recent(tx: WriteTx, input: BridgeUpdate) {
  return tx.conn
    .prepare(
      'select message_id,sender_id,sender_name,text,received_at from bridge_chat_buffer where account_id=? and chat_id=? order by received_at desc,rowid desc',
    )
    .all(input.accountId, input.chatId) as Update[];
}

function retain(tx: WriteTx, input: BridgeUpdate, now: number) {
  const { accountId, chatId, senderId, senderName, deliveryId, text } = input;
  const name = senderName.replace(/\s+/gu, ' ');
  const written = tx.conn
    .prepare(
      'insert into bridge_chat_buffer(account_id,chat_id,message_id,sender_id,sender_name,text,received_at) values (?,?,?,?,?,?,?) on conflict do nothing',
    )
    .run(
      accountId,
      chatId,
      deliveryId,
      senderId,
      name,
      text.slice(0, MAX_CHARS - name.length - 2),
      now,
    );
  if (!written.changes) return;
  let size = 0;
  const discard = tx.conn.prepare(
    'delete from bridge_chat_buffer where account_id=? and chat_id=? and message_id=?',
  );
  for (const [index, row] of recent(tx, input).entries()) {
    size += row.text.length + row.sender_name.length + 2 + (index ? 1 : 0);
    if (index >= MAX_UPDATES || size > MAX_CHARS) discard.run(accountId, chatId, row.message_id);
  }
}

export function createGroupContext({ clock, db }: Pick<EngineCtx, 'clock' | 'db'>) {
  const pending = new Map<string, { accountId: string; updates: Update[] }>();
  const cutoff = () => clock.now() - LIFETIME;
  let timer: CancelTimer | undefined;
  function expire(tx: WriteTx) {
    tx.conn.prepare('delete from bridge_chat_buffer where received_at<=?').run(cutoff());
  }
  function arm() {
    if (timer || !db.conn.open) return;
    const oldest = db.conn
      .prepare('select min(received_at) from bridge_chat_buffer')
      .pluck()
      .get() as number | null;
    if (oldest === null) return;
    if (oldest <= cutoff()) {
      db.write(expire);
      for (const [id, item] of pending) {
        item.updates = item.updates.filter((row) => row.received_at > cutoff());
        if (!item.updates.length) pending.delete(id);
      }
      arm();
      return;
    }
    timer = clock.setTimer(Math.min(LIFETIME, oldest - cutoff()), () => {
      timer = undefined;
      arm();
    });
  }
  return {
    start: arm,
    stop() {
      timer?.();
      timer = undefined;
      pending.clear();
    },
    receive(tx: WriteTx, input: BridgeUpdate, runId?: string) {
      if (!input.group) return;
      expire(tx);
      tx.afterCommit(arm);
      if (runId) {
        const updates: Update[] = [];
        for (const row of recent(tx, input)) {
          if (row.sender_id === input.senderId) break;
          updates.push(row);
        }
        if (updates.length)
          tx.afterCommit(() =>
            pending.set(runId, { accountId: input.accountId, updates: updates.reverse() }),
          );
      }
      retain(tx, input, clock.now());
    },
    triggerPayload(runId: string) {
      const rows = pending.get(runId)?.updates.filter((row) => row.received_at > cutoff());
      return rows?.length ? rows.map((row) => row.sender_name + ': ' + row.text).join('\n') : null;
    },
    finish(runId: string) {
      pending.delete(runId);
    },
    disconnect(tx: WriteTx, accountId: string) {
      tx.conn.prepare('delete from bridge_chat_buffer where account_id=?').run(accountId);
      tx.afterCommit(() => {
        for (const [id, item] of pending) if (item.accountId === accountId) pending.delete(id);
      });
    },
  };
}
