import type { TaintStore } from '../../guardrails';
import type { Kernel } from './types';

/**
 * L09 §5.15 effect 3 (guardrails fixer's request): a URL that appeared verbatim in a user message
 * of the root run is free to fetch. Before each model step the driver notes the URLs of the root
 * run's user messages (its triggering message and the steers into the run tree) in `run_urls`
 * with source `user`; `recordUrl` normalises and ignores repeats.
 */

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"'`]+/gi;
/** Sentence punctuation that ends a URL in prose rather than belonging to it. */
const TRAILING = /[.,;:!?)\]}]+$/;
const MAX_URLS = 200;

export function urlsOf(text: string): string[] {
  const out = new Set<string>();
  for (const match of text.matchAll(URL_PATTERN)) {
    out.add(match[0].replace(TRAILING, ''));
    if (out.size >= MAX_URLS) break;
  }
  return [...out];
}

export function userUrlsOf(k: Kernel, taint: Pick<TaintStore, 'recordUrl'>) {
  const rootOf = k.db.conn
    .prepare('select coalesce(root_run_id, id) from runs where id = ?')
    .pluck();
  const texts = k.db.conn
    .prepare(
      `select m.text from messages m
        where m.author_kind = 'user' and (
          m.id = (select input_message_id from runs where id = @root)
          or m.run_id in (select id from runs where id = @root or root_run_id = @root))`,
    )
    .pluck();
  return {
    noteUserUrls(runId: string): void {
      const root = rootOf.get(runId) as string | undefined;
      if (root === undefined) return;
      const urls = (texts.all({ root }) as string[]).flatMap(urlsOf);
      if (urls.length === 0) return;
      k.db.write((tx) => {
        for (const url of urls) taint.recordUrl(root, url, 'user', tx);
      });
    },
  };
}
