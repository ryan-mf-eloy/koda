import type { Migration } from './types';

/**
 * Chat bridges (L18 §2.3, §5.14): who is paired, the open pairing code of each account, the
 * conversation of each account, chat and sender, what was dropped and the limits. Codes are stored
 * as hashes. The message buffer has existed since M5.
 */
export const bridgesInit: Migration = {
  id: '20261225000700_bridges_init',
  sql: `
CREATE TABLE bridge_pairings (
  account_id       TEXT    NOT NULL REFERENCES integration_accounts (id) ON DELETE CASCADE,
  external_user_id TEXT    NOT NULL CHECK (length(external_user_id) BETWEEN 1 AND 256),
  label            TEXT    NOT NULL CHECK (length(label) <= 80),
  is_owner         INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1)),
  paired_at        INTEGER NOT NULL,
  PRIMARY KEY (account_id, external_user_id)
) STRICT;

CREATE TABLE bridge_codes (
  account_id TEXT    NOT NULL PRIMARY KEY REFERENCES integration_accounts (id) ON DELETE CASCADE,
  code_hash  TEXT    NOT NULL CHECK (length(code_hash) = 64),
  expires_at INTEGER NOT NULL,
  is_owner   INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1))
) STRICT;

CREATE TABLE bridge_chats (
  account_id         TEXT    NOT NULL REFERENCES integration_accounts (id) ON DELETE CASCADE,
  chat_id            TEXT    NOT NULL,
  external_user_id   TEXT    NOT NULL,
  conversation_id    TEXT    NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  rate_window_start  INTEGER NOT NULL DEFAULT 0,
  rate_count         INTEGER NOT NULL DEFAULT 0 CHECK (rate_count >= 0),
  slowdown_notice_at INTEGER,
  PRIMARY KEY (account_id, chat_id, external_user_id)
) STRICT;
CREATE INDEX bridge_chats_conversation ON bridge_chats (conversation_id);

CREATE TABLE bridge_drops (
  account_id     TEXT    NOT NULL REFERENCES integration_accounts (id) ON DELETE CASCADE,
  chat_id        TEXT    NOT NULL,
  reason         TEXT    NOT NULL CHECK (reason IN (
                   'unpaired', 'kill-switch', 'rate', 'agent-archived', 'audience')),
  dropped_count  INTEGER NOT NULL DEFAULT 0 CHECK (dropped_count >= 0),
  last_notice_at INTEGER,
  PRIMARY KEY (account_id, chat_id, reason)
) STRICT;

CREATE TABLE bridge_settings (
  account_id          TEXT    NOT NULL PRIMARY KEY REFERENCES integration_accounts (id) ON DELETE CASCADE,
  transcribe_voice    INTEGER NOT NULL DEFAULT 0 CHECK (transcribe_voice IN (0, 1)),
  transcribe_ack_at   INTEGER,
  sender_hourly_limit INTEGER NOT NULL DEFAULT 30 CHECK (sender_hourly_limit BETWEEN 1 AND 300),
  sender_queue_limit  INTEGER NOT NULL DEFAULT 5 CHECK (sender_queue_limit BETWEEN 1 AND 20),
  CHECK (transcribe_voice = 0 OR transcribe_ack_at IS NOT NULL)
) STRICT;
`,
};
