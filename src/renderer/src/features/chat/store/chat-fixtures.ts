import type { ComposerSettings } from '@/domain';
import { emptyTranscript } from '@/services';
import { useChatStore } from './chat-store';

/** Tests only: an open, empty conversation in the store. */
export function seedChat(
  id: string,
  composer: ComposerSettings = { modelId: 'm', effort: 'medium', permissionMode: 'ask' },
): void {
  useChatStore.getState().seed(id, {
    coreId: id,
    transcript: emptyTranscript(id),
    composer,
    nextCursor: null,
    queuePaused: false,
  });
}
