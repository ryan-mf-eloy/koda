import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { uploadBytes, useDataLayer, runCommand } from '@/services';
import type { KnowledgeItem } from '@/domain';
import { toast } from '@/design-system/primitives';
import { fileItem } from '../lib/knowledge';

export function useIndexing(agentId: string | undefined, add: (next: KnowledgeItem[]) => void) {
  const { t } = useTranslation('agents');
  const layer = useDataLayer();
  const controller = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number>();
  useEffect(() => () => controller.current?.abort(), []);
  async function stage(files: File[]) {
    if (controller.current || !files.length) return;
    const operation = new AbortController();
    controller.current = operation;
    const signal = operation.signal;
    setProgress(0);
    try {
      const uploads = [];
      for (const file of files) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        signal.throwIfAborted();
        uploads.push(
          await uploadBytes(
            layer,
            { name: file.name, bytes },
            {
              signal,
              onProgress: (done, total) =>
                setProgress(Math.floor(((uploads.length + done / total) * 100) / files.length)),
            },
          ),
        );
      }
      signal.throwIfAborted();
      if (!agentId) {
        add(
          uploads.map((ref) => ({
            ...fileItem({ name: ref.name, size: ref.sizeBytes }, new Date().toISOString()),
            uploadId: ref.uploadId,
          })),
        );
        return;
      }
      const { skipped } = await runCommand('knowledge.addFiles', { agentId, uploads });
      if (skipped.length)
        toast({
          tone: 'danger',
          title: t('indexing.skipped', { count: skipped.length }),
          description: skipped.map((s) => s.code).join(', '),
        });
    } catch {
      if (!signal.aborted) toast({ tone: 'danger', title: t('indexing.warning') });
    } finally {
      controller.current = null;
      setProgress(undefined);
    }
  }
  return { stage, progress, cancel: () => controller.current?.abort() };
}
