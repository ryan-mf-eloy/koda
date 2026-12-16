import type { Principal } from '@koda/contracts/principal';
import type { WriteTx } from '../../db';

/** Only the user's own triggering text can give a run a directive (L07 §5.10). */
export function directive(text: string, principal: Principal) {
  if (principal !== 'local-desktop' && !principal.startsWith('device:')) return;
  const match = /^\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  const argument = match?.[2]?.trim();
  if (match?.[1] === 'plan' && argument) return { kind: 'plan' as const };
}

export function inputDirective(db: Pick<WriteTx, 'conn'>, sessionId: string, messageId: string) {
  const row = db.conn
    .prepare(
      `select m.text,e.principal from messages m join session_events e
         on e.session_id=m.session_id and e.seq=m.first_seq and e.message_id=m.id
        where m.id=? and m.session_id=? and m.author_kind='user' and m.branch='current'
          and m.status='complete' and e.type='message.created' and json_extract(e.payload,'$.deliveredBy') is null
          and json_extract(e.payload,'$.imported') is null`,
    )
    .get(messageId, sessionId) as { text: string; principal: Principal } | undefined;
  return row && directive(row.text, row.principal);
}
