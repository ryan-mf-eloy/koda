import type { Message } from '@/domain';

export interface SharedFile {
  id: string;
  name: string;
  kind: 'file' | 'image' | 'link';
  sizeBytes?: number;
  detail?: string;
  at: string;
  messageId: string;
  mime?: string;
  /** Image pixels (object URL or data URI) for the thumbnail and lightbox. */
  url?: string;
  width?: number;
  height?: number;
  /** Set for files attached to a message: their position in `message.attachments`. */
  attachmentIndex?: number;
}

/** Files, images and links shared in a conversation, newest first. */
export function sharedFiles(messages: Message[]): SharedFile[] {
  const result: SharedFile[] = [];
  for (const message of messages) {
    message.attachments?.forEach((file, i) =>
      result.push({
        id: `${message.id}-a${i}`,
        name: file.name,
        kind: file.mime.startsWith('image/') && file.url ? 'image' : 'file',
        sizeBytes: file.sizeBytes,
        at: message.createdAt,
        messageId: message.id,
        mime: file.mime,
        url: file.url,
        width: file.width,
        height: file.height,
        attachmentIndex: i,
      }),
    );
    message.blocks.forEach((block, i) => {
      const id = `${message.id}-b${i}`;
      if (block.type === 'file')
        result.push({
          id,
          name: block.name,
          kind: 'file',
          sizeBytes: block.sizeBytes,
          at: message.createdAt,
          messageId: message.id,
          mime: block.mime,
        });
      if (block.type === 'images')
        block.images.forEach((image) =>
          result.push({
            id: `${id}-${image.id}`,
            name: image.alt,
            kind: image.video ? 'file' : 'image',
            mime: image.video ? 'video/mp4' : 'image/png',
            url: image.video ? undefined : image.src,
            width: image.width,
            height: image.height,
            at: message.createdAt,
            messageId: message.id,
          }),
        );
      if (block.type === 'link')
        result.push({
          id,
          name: block.title,
          kind: 'link',
          detail: block.site,
          at: message.createdAt,
          messageId: message.id,
        });
    });
  }
  return result.reverse();
}
