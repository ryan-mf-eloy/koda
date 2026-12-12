import { KodaError, toKodaError } from '@koda/contracts/errors';
import { commandFeedback } from './data/feedback';
import { getDataLayer } from './data/runtime';

/** How long a click waits for the link to the Core (the same as a command, L30 §4.2). */
const READY_MS = 5_000;

/**
 * `media.allowOnce` (L03 §3): a token for one remote URL, served through `koda-img`. It answers
 * `{ token }`, not a `CommandResult`, so it does not go through the command runner (which would
 * read a change sequence out of it); the failure shows the same toast every command's does.
 * A token is sensitive in effect: it is kept in memory, never persisted or logged.
 */
export async function allowRemoteImageOnce(url: string): Promise<string> {
  const layer = getDataLayer();
  if (!layer.connection.isReady() && !(await layer.connection.waitReady(READY_MS))) {
    const error = new KodaError('core.unavailable', { detail: 'not sent' });
    commandFeedback().toast(error.messageRef);
    throw error;
  }
  try {
    const { token } = await layer.transport.client.media.allowOnce({ url });
    return token;
  } catch (caught) {
    const error = toKodaError(caught);
    commandFeedback().toast(error.messageRef);
    throw error;
  }
}
