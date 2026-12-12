import { MAIN_TO_CORE_CALLS } from '@koda/contracts/host-bridge';
import { KodaError } from '../../kernel';
import type { Media } from '../../media';
import type { MediaFacade } from '../routes/media';
import type { Kernel } from './types';

/**
 * `media.*` (L03 §3) over `core/media`: `addHost` publishes under `settings` (the Privacy pane
 * lists the allow-list there), `allowOnce` writes nothing.
 */
export function mediaFacade(k: Pick<Kernel, 'feed'>, media: Media): MediaFacade {
  return {
    // A command result like every command's (renderer fixer's request); nothing is written.
    allowOnce: (input) => ({ value: media.allowOnce(input), changeSeq: k.feed.head() }),
    addHost: (input) =>
      media.addHost(input, (tx) =>
        k.feed.append(tx, [{ topic: 'settings', entityId: 'media.allowlist', op: 'upsert' }]),
      ),
  };
}

/** Main → Core `media.fetchImage` (`koda-img`): params parsed at the boundary, bytes as base64. */
export async function mediaHostCall(
  media: Media,
  method: 'media.fetchImage',
  params: unknown,
): Promise<unknown> {
  const parsed = MAIN_TO_CORE_CALLS[method].params.safeParse(params);
  if (!parsed.success) throw new KodaError('rpc.invalid_input', { detail: method });
  const image = await media.fetchImage(parsed.data);
  return image.status === 'ok'
    ? {
        status: 'ok',
        contentType: image.contentType,
        data: Buffer.from(image.data).toString('base64'),
      }
    : image;
}
