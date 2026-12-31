import { Link } from 'react-router';
import { useIntegrationViews } from '@/services/integrations';
import { integrationHref } from '@/features/integrations';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { brandLabel } from '@/design-system/brands';
import { Button, Checkbox, Dialog, Skeleton } from '@/design-system/primitives';
import { useQuery, runCommand } from '@/services';
import type { KnowledgeSourceBrand } from '../lib/knowledge';
import { Retry } from './Retry';

type Props = { brand: KnowledgeSourceBrand; agentId?: string; itemId?: string; close: () => void };
export function ConnectSourceDialog(props: Props) {
  const { t } = useTranslation('agents');
  const sources = useQuery('knowledge.sources', {});
  const catalogue = useIntegrationViews();
  const id =
    (
      { 'google-drive': 'google', onedrive: 'microsoft', sharepoint: 'microsoft' } as Partial<
        Record<KnowledgeSourceBrand, string>
      >
    )[props.brand] ?? props.brand;
  const integration = catalogue.data?.find((row) => row.id === id);
  const source = sources.data?.find((row) => row.brand === props.brand);
  return (
    <Dialog
      open
      title={brandLabel(props.brand)}
      closeLabel={t('common:actions.close')}
      onOpenChange={(open) => {
        if (!open) props.close();
      }}
    >
      {!props.agentId ? (
        <p>{t('indexing.later')}</p>
      ) : sources.status === 'loading' ? (
        <Skeleton lines={3} />
      ) : !sources.data ? (
        <Retry retry={sources.refetch} />
      ) : !source?.connected || !source.accountIds.length ? (
        catalogue.status === 'loading' ? (
          <Skeleton lines={2} />
        ) : integration?.available && source ? (
          <Button asChild>
            <Link onClick={props.close} to={integrationHref(integration.id)}>
              {t('common:actions.connect')}
            </Link>
          </Button>
        ) : (
          <p>{t('indexing.unavailable')}</p>
        )
      ) : (
        source.accountIds.map((accountId) => (
          <Browse
            label={integration?.accounts.find((row) => row.id === accountId)?.name}
            key={accountId}
            {...props}
            agentId={props.agentId!}
            accountId={accountId}
          />
        ))
      )}
    </Dialog>
  );
}
function Browse({
  brand,
  agentId,
  itemId,
  accountId,
  label,
  close,
}: Props & { agentId: string; accountId: string; label?: string }) {
  const { t } = useTranslation('agents');
  const [trail, setTrail] = useState<string[]>([]);
  const [selection, set] = useState<{ externalId: string; name: string }[]>([]);
  const [busy, pending] = useState(false);
  const page = useQuery('knowledge.sourceBrowse', { brand, accountId, parentId: trail.at(-1) });
  if (!page.data)
    return page.status === 'loading' ? <Skeleton lines={3} /> : <Retry retry={page.refetch} />;
  async function connect() {
    pending(true);
    try {
      if (itemId) await runCommand('knowledge.updateSelection', { id: itemId, selection });
      else await runCommand('knowledge.connect', { brand, agentId, accountId, selection });
      close();
    } catch {
      pending(false);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <p>
        {label ?? accountId} · {t('knowledge.connect.syncHint')}
      </p>
      {trail.length > 0 && (
        <Button size="sm" onClick={() => setTrail(trail.slice(0, -1))}>
          {t('common:actions.back')}
        </Button>
      )}
      {!page.data.entries.length && <p>{t('indexing.empty')}</p>}
      {page.data.entries.map(({ externalId, name, kind, itemCount }) => (
        <div key={externalId} className="flex items-center gap-2">
          <Checkbox
            label={name}
            checked={selection.some((s) => s.externalId === externalId)}
            onCheckedChange={(on) =>
              set((prev) =>
                on === true
                  ? [...prev, { externalId, name }]
                  : prev.filter((s) => s.externalId !== externalId),
              )
            }
          />
          {itemCount !== undefined && <span>{itemCount}</span>}
          {kind !== 'file' && (
            <Button size="sm" onClick={() => setTrail([...trail, externalId])}>
              {t('indexing.show')}
            </Button>
          )}
        </div>
      ))}
      <Button disabled={!selection.length || busy} onClick={connect}>
        {t('knowledge.connect.submit')}
      </Button>
    </div>
  );
}
