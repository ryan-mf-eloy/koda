import type { WriteTx } from '../db';
import type { InboxContext } from './context';
import type { InboxMatch } from './ports';

const MATCH_SQL = {
  approvalId: 'approval_id = @value',
  reconnectHref:
    "kind='failed' and title_key in ('inbox.mcp_auth_required','inbox.account_expired') and href=@value",
  needsYouKey: 'needs_you_key = @value',
  coalesceKey: 'coalesce_key = @value',
  formsOfRun: "kind = 'decision' and coalesce_key like @value escape '\\'",
} as const;

/** `InboxResolver.resolve`: reads the unread items out of the inbox when their subject is gone. */
export function resolveItems(
  ctx: InboxContext,
  match: InboxMatch,
  resolution: string,
  tx: WriteTx,
): string[] {
  const [column, raw] = Object.entries(match)[0] as [keyof typeof MATCH_SQL, string];
  const value = column === 'formsOfRun' ? `input:${raw.replace(/[\\%_]/g, '\\$&')}:%` : raw;
  const ids = tx.conn
    .prepare(
      `update inbox_items set read_at = @now,
         resolved_option_id = case when kind = 'decision' then coalesce(resolved_option_id, @resolution)
           else resolved_option_id end
       where read_at is null and ${MATCH_SQL[column]} returning id`,
    )
    .pluck()
    .all({ now: ctx.clock.now(), resolution, value }) as string[];
  if (ids.length > 0) ctx.changed(tx, ids);
  return ids;
}
