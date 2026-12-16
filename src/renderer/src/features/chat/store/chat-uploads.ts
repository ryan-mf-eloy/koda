import type { MessageAttachment } from '@/domain';
import {
  audioWave,
  createUpload,
  errorCode,
  grantDroppedFiles,
  pickGrants,
  uploadGrants,
  type DataLayer,
  type PendingUpload,
} from '@/services';
import { filesToAttachments } from '../lib/attachments';

type Receipt = Awaited<ReturnType<PendingUpload['run']>>;
export type ChatUpload = {
  id: number;
  file: MessageAttachment;
  progress: number;
  error?: string;
  receipt?: Receipt;
};
interface Staged extends ChatUpload {
  source?: File;
  upload?: PendingUpload;
}
interface Uploads {
  rows: ChatUpload[];
  picking: boolean;
  sending: boolean;
  error?: 'count' | 'fileSize' | 'batchSize' | 'grant';
}
export const EMPTY_UPLOADS: Uploads = { rows: [], picking: false, sending: false };
const fileLimit = 100_000_000;
const batchLimit = 200_000_000;
const maxFiles = 10;

function limit(before: MessageAttachment[], more: MessageAttachment[]) {
  if (before.length + more.length > maxFiles) return 'count';
  if (more.some((f) => f.sizeBytes > fileLimit)) return 'fileSize';
  if ([...before, ...more].reduce((n, f) => n + f.sizeBytes, 0) > batchLimit) return 'batchSize';
  return undefined;
}

function fileView({ uploadId: _id, ...file }: Receipt): MessageAttachment {
  return file.mime.startsWith('image/')
    ? { ...file, url: 'koda-blob://' + file.blobId + '?derivative=display-image' }
    : file;
}

/** Receipts belong to this mounted composer until sessions.send accepts them. */
export function chatUploads(layer: DataLayer, onChange: (state: Uploads) => void) {
  const staged = new Map<number, Staged>();
  let seq = 0;
  let picking = false;
  let sending = false;
  let closed = false;
  let error: Uploads['error'];
  const publish = () => {
    if (!closed)
      onChange({
        rows: Array.from(staged.values(), ({ id, file, progress, receipt, error }) => ({
          id,
          file,
          progress,
          receipt,
          error,
        })),
        picking,
        sending,
        error,
      });
  };
  const discard = ({ uploadId }: Receipt) =>
    void layer.runCommand('uploads.cancel', { uploadId }).catch(() => undefined);
  function release(entry: Staged) {
    if (entry.receipt) discard(entry.receipt);
    else void entry.upload?.cancel().catch(() => undefined);
  }
  const check = (more: MessageAttachment[]) => {
    error = limit(
      Array.from(staged.values(), (r) => r.file),
      more,
    );
    publish();
    return !error;
  };
  async function transfer(entry: Staged) {
    const file = entry.source;
    if (!file || closed || !staged.has(entry.id)) return;
    entry.error = undefined;
    publish();
    try {
      if (!entry.upload) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!staged.has(entry.id)) return;
        const audio =
          file.type.startsWith('audio/') ||
          /\.(?:wav|webm|mp3|ogg|opus|m4a|flac|aac)$/i.test(file.name);
        const wave = audio ? await audioWave(bytes) : undefined;
        if (!staged.has(entry.id)) return;
        entry.upload = createUpload(
          layer,
          { name: entry.file.name, bytes, waveform: wave?.waveform },
          {
            onProgress: (received, total) => {
              entry.progress = total ? Math.floor((100 * received) / total) : 0;
              publish();
            },
          },
        );
      }
      const ref = await entry.upload.run();
      entry.receipt = ref;
      entry.file = fileView(ref);
      entry.progress = 100;
      // The upload handle owns a byte copy. A committed file needs just its receipt.
      entry.upload = undefined;
      entry.source = undefined;
    } catch (reason) {
      entry.error = errorCode(reason) ?? 'upload.not_found';
    }
    publish();
  }
  function add(files: readonly File[]) {
    if (sending || closed || !files.length) return;
    const views = filesToAttachments(files);
    if (!check(views)) return;
    const added = views.map((file, i) => {
      const row = { file, id: ++seq, progress: 0, source: files[i] };
      staged.set(row.id, row);
      return row;
    });
    publish();
    // Leave only one uncommitted file copy in memory for each selection.
    void (async () => {
      for (const row of added) await transfer(row);
    })();
  }
  async function native(files?: readonly File[]) {
    if (picking || sending || closed) return;
    if (files && !check(filesToAttachments(files))) return;
    picking = true;
    error = undefined;
    publish();
    try {
      const grants = await (files
        ? grantDroppedFiles(files)
        : pickGrants(layer, { kind: 'file', multiple: true }));
      if (!grants.length || closed) return;
      if (staged.size + grants.length > maxFiles) {
        error = 'count';
        return;
      }
      const refs = await uploadGrants(layer, grants);
      if (closed || !check(refs)) {
        refs.forEach(discard);
        return;
      }
      for (const ref of refs) {
        const id = ++seq;
        staged.set(id, { id, file: fileView(ref), receipt: ref, progress: 100 });
      }
    } catch {
      error = 'grant';
    } finally {
      picking = false;
      publish();
    }
  }
  function clear(releaseAll: boolean) {
    if (releaseAll) staged.forEach(release);
    staged.clear();
  }
  return {
    add,
    native,
    retry(id: number) {
      const row = staged.get(id);
      if (row?.error) void transfer(row);
    },
    remove(id: number) {
      const row = staged.get(id);
      if (sending || !row) return;
      staged.delete(id);
      release(row);
      error = undefined;
      publish();
    },
    async submit(run: (uploadIds: Receipt['uploadId'][]) => Promise<boolean>) {
      if (closed || sending || picking) return;
      const ids = Array.from(staged.values()).flatMap((r) =>
        r.receipt ? [r.receipt.uploadId] : [],
      );
      if (ids.length !== staged.size) return;
      sending = true;
      publish();
      let accepted = false;
      try {
        accepted = await run(ids);
      } finally {
        if (accepted || closed) clear(!accepted);
        sending = false;
        error = undefined;
        publish();
      }
    },
    close() {
      closed = true;
      if (!sending) clear(true);
    },
  };
}
