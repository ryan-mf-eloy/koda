import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem, KnowledgeSourceBrand } from '@/domain';
import { useQuery, runCommand, type OutputOf } from '@/services';
import {
  Button,
  Checkbox,
  Dialog,
  Field,
  Input,
  Skeleton,
  Select,
} from '@/design-system/primitives';
import { DownloadControl } from '@/features/settings';
import { translateMessage } from '@/shared/i18n/translate-message';
import { usePage } from './use-page';
import { KnowledgeResume } from './KnowledgeResume';
import { Retry } from './Retry';
type Item = OutputOf<'knowledge.get'>;
type Change = (brand: KnowledgeSourceBrand) => void;
export function KnowledgeDetails({ item, change }: { item: KnowledgeItem; change: Change }) {
  const { t } = useTranslation('agents');
  const [open, set] = useState(false);
  const { data, status, refetch } = useQuery('knowledge.get', { id: item.id }, { enabled: open });
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => set(true)}>
        {t('indexing.docs')}
      </Button>
      <Dialog
        open={open}
        title={item.name}
        onOpenChange={set}
        closeLabel={t('common:actions.close')}
      >
        {data ? (
          <Details
            item={data}
            refresh={refetch}
            change={(brand) => {
              set(false);
              change(brand);
            }}
          />
        ) : status === 'loading' ? (
          <Skeleton lines={3} />
        ) : (
          <Retry retry={refetch} />
        )}
      </Dialog>
    </>
  );
}
function Details({
  item,
  change,
  refresh,
}: {
  item: Item;
  change: Change;
  refresh: () => Promise<void>;
}) {
  const { t, i18n } = useTranslation('agents');
  const reason = (key: string) =>
    /^(?:knowledge|upload)\.[a-z_]+$/.test(key) && i18n.exists(key, { ns: 'errors' })
      ? translateMessage({ key })
      : t('indexing.reasonUnavailable');
  const { id, paused, source } = item;
  const docs = usePage('knowledge.docs', { id, limit: 100 });
  return (
    <div className="flex flex-col gap-3 text-sm">
      {item.error && <p role="alert">{translateMessage(item.error)}</p>}
      {item.warnings.map((warning, i) => (
        <p key={i}>{translateMessage(warning)}</p>
      ))}
      {item.skipped > 0 && <p>{t('indexing.skipped', { count: item.skipped })}</p>}
      {item.origin !== 'upload' && (
        <Button
          size="sm"
          disabled={item.syncing}
          onClick={() => void runCommand('knowledge.syncNow', { id }).catch(() => undefined)}
        >
          {t(item.syncing ? 'indexing.syncing' : 'indexing.sync')}
        </Button>
      )}
      {source && <Button onClick={() => change(source.brand)}>{t('indexing.change')}</Button>}
      {(item.origin === 'upload' || item.origin === 'local-folder') && (
        <Checkbox
          label={t('indexing.untrusted')}
          checked={item.untrusted}
          onCheckedChange={(v) =>
            void runCommand('knowledge.setUntrusted', { id, untrusted: v === true }).catch(
              () => undefined,
            )
          }
        />
      )}
      <Checkbox
        label={t('indexing.host')}
        checked={item.hostCopy}
        onCheckedChange={(v) =>
          void runCommand('knowledge.setHostCopy', { id, enabled: v === true }).catch(
            () => undefined,
          )
        }
      />
      {paused && (
        <KnowledgeResume
          key={paused.estimateId ?? JSON.stringify(paused)}
          item={item}
          estimate={paused}
          refresh={refresh}
        />
      )}
      <Media item={item} />
      {docs.failed ? (
        <Retry retry={docs.refetch} />
      ) : docs.status === 'loading' ? (
        <Skeleton lines={3} />
      ) : (
        <ul>
          {docs.items.map((row) => (
            <li key={row.externalId} className="break-words">
              {row.title} · {t(`knowledge.status.${row.status}`)}{' '}
              {row.skipReason && reason(row.skipReason)}
            </li>
          ))}
        </ul>
      )}
      {docs.hasMore && <Button onClick={docs.fetchNext}>{t('recall.more')}</Button>}
    </div>
  );
}
function Media({ item }: { item: Item }) {
  const { t } = useTranslation('agents');
  const [readImages, setImages] = useState(item.readImages);
  const [model, setModel] = useState(item.ocrModelId ?? '');
  const [transcribeMedia, transcribe] = useState(item.transcribeMedia);
  return (
    <>
      <Field label={t('indexing.images')}>
        <Select
          value={readImages}
          onValueChange={setImages}
          options={[
            { value: 'off', label: t('indexing.off') },
            { value: 'local', label: t('indexing.device') },
            { value: 'model', label: t('indexing.remote') },
          ]}
        />
      </Field>
      {readImages === 'local' && <DownloadControl kind="ocr" />}
      {readImages === 'model' && (
        <Field label={t('indexing.model')}>
          <Input value={model} onChange={(e) => setModel(e.target.value)} />
        </Field>
      )}
      <Checkbox
        label={t('indexing.transcribe')}
        checked={transcribeMedia}
        onCheckedChange={(v) => transcribe(v === true)}
      />
      {(transcribeMedia || readImages === 'model') && <p>{t('indexing.charge')}</p>}
      <Button
        disabled={readImages === 'model' && !model.trim()}
        onClick={() =>
          void runCommand('knowledge.setMediaReading', {
            id: item.id,
            readImages,
            transcribeMedia,
            ...(readImages === 'model' ? { ocrModelId: model.trim() } : {}),
          }).catch(() => undefined)
        }
      >
        {t('common:actions.save')}
      </Button>
    </>
  );
}
