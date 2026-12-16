import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog } from '@/design-system/primitives';
import {
  runCommand,
  errorCode,
  errorParams,
  useDataLayer,
  useQuery,
  type OutputOf,
  type DataLayer,
} from '@/services';
import { formatCost, formatTokens } from '@/shared/lib/format';
import { QueryNotice } from '../components/QueryNotice';
import { SettingRow } from '../components/SettingRow';

type Estimate = { tokens: number; costMicro: number | null };
type Choice = {
  providerId: OutputOf<'providers.models'>[number]['providerId'];
  provider: string;
  model: string;
  title: string;
};
type Providers = OutputOf<'providers.list'>;
type Models = OutputOf<'providers.models'>;
type Build = NonNullable<OutputOf<'memory.embeddingStatus'>['building']>;
type Review = { choice: Choice; estimate?: Estimate; resume?: Build };

function connectedChoices(connections: Providers, models: Models) {
  const providers = new Map(
    connections.filter((c) => c.enabled && c.status === 'connected').map((c) => [c.id, c.name]),
  );
  return models.flatMap((model) => {
    const provider = providers.get(model.providerId);
    if (!provider || !model.enabled || !model.available || model.kind !== 'embedding') return [];
    return [{ providerId: model.providerId, provider, model: model.slug, title: model.name }];
  });
}
function estimateOf(error: unknown): Estimate | undefined {
  if (errorCode(error) !== 'embedding.confirm_required') return;
  const params = errorParams(error);
  const tokens = params?.['tokens'];
  const cost = params?.['costMicro'];
  if (typeof tokens !== 'number' || tokens < 0) return;
  return { tokens, costMicro: typeof cost === 'number' && cost >= 0 ? cost : null };
}
function EstimateNotice({ estimate }: { estimate: Estimate }) {
  const { t, i18n } = useTranslation('settings');
  const cost =
    estimate.costMicro === null
      ? t('memory.unknown')
      : formatCost(estimate.costMicro / 1_000_000, i18n.language);
  return (
    <p role="status" className="text-sm text-fg">
      {t('memory.estimate', { tokens: formatTokens(estimate.tokens, i18n.language), cost })}
    </p>
  );
}

async function resumeBuild(layer: DataLayer, build: Build) {
  const latest = (await layer.readAfterWrites(
    'memory.embeddingStatus',
    {},
    'memory.setEmbeddingModel',
  )) as OutputOf<'memory.embeddingStatus'>;
  const now = latest.building;
  if (
    !now?.paused ||
    now.id !== build.id ||
    now.model !== build.model ||
    now.providerId !== build.providerId ||
    now.paused.reason !== build.paused?.reason ||
    now.paused.tokens !== build.paused.tokens ||
    now.paused.costMicro !== build.paused.costMicro
  )
    return false;
  await runCommand('memory.resumeEmbedding', {
    confirmEstimate: true,
    expectedSpaceId: build.id,
  });
  return true;
}

async function chooseProvider(layer: DataLayer, review: Review) {
  const { choice, estimate, resume } = review;
  const [connections, models] = await Promise.all([
    layer.readAfterWrites('providers.list', {}, 'memory.setEmbeddingModel') as Promise<Providers>,
    layer.readAfterWrites(
      'providers.models',
      { kind: 'embedding', enabledOnly: true },
      'memory.setEmbeddingModel',
    ) as Promise<Models>,
  ]);
  const offered = connectedChoices(connections, models).some(
    (c) =>
      c.providerId === choice.providerId &&
      c.model === choice.model &&
      c.provider === choice.provider,
  );
  if (!offered) return false;
  if (resume) return resumeBuild(layer, resume);
  await runCommand('memory.setEmbeddingModel', {
    kind: 'provider',
    providerId: choice.providerId,
    model: choice.model,
    ...(estimate ? { confirmEstimate: true } : {}),
  });
  return true;
}

function useReview(refresh: () => Promise<void>) {
  const layer = useDataLayer();
  const [current, setCurrent] = useState<Review>();
  const [failure, setFailure] = useState<'changed' | 'rejected'>();
  const [pending, setPending] = useState(false);
  async function submit() {
    if (!current || pending) return;
    setPending(true);
    setFailure(undefined);
    try {
      if (!(await chooseProvider(layer, current))) setFailure('changed');
      setCurrent(undefined);
    } catch (error) {
      const estimate = estimateOf(error);
      if (estimate && !current.estimate) setCurrent({ ...current, estimate });
      else {
        setFailure(errorCode(error) === 'embedding.nothing_paused' ? 'changed' : 'rejected');
        setCurrent(undefined);
      }
    } finally {
      setPending(false);
      await refresh();
    }
  }
  return { current, setCurrent, pending, failure, submit };
}

function ReviewDialog({ review }: { review: ReturnType<typeof useReview> }) {
  const { t } = useTranslation('settings');
  const { current, pending, submit, setCurrent } = review;
  if (!current) return null;
  const { choice, estimate, resume } = current;
  const cancel = () => {
    if (!pending) setCurrent(undefined);
  };
  return (
    <Dialog
      open
      title={t(estimate ? 'memory.confirmTitle' : 'memory.providerTitle')}
      description={t('memory.providerConsent', { provider: choice.provider, model: choice.model })}
      onOpenChange={(next) => {
        if (!next) cancel();
      }}
      hideClose
      size="sm"
      footer={
        <>
          <Button variant="ghost" disabled={pending} onClick={cancel}>
            {t('memory.cancel')}
          </Button>
          <Button variant="primary" loading={pending} onClick={() => void submit()}>
            {t(estimate ? 'memory.confirm' : 'memory.useProvider')}
          </Button>
        </>
      }
    >
      {estimate && <EstimateNotice estimate={estimate} />}
      {resume?.paused?.reason === 'budget' && (
        <p className="text-xs text-fg-muted">{t('memory.budget')}</p>
      )}
    </Dialog>
  );
}

function ChoiceList({
  choices,
  build,
  review,
}: {
  choices: Choice[];
  build: Build | null;
  review: ReturnType<typeof useReview>;
}) {
  const { t } = useTranslation('settings');
  const { setCurrent, pending } = review;
  if (!choices.length) return <p className="text-xs text-fg-muted">{t('memory.connect')}</p>;
  return (
    <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto">
      {choices.map((choice) => {
        const paused =
          build?.paused && build.providerId === choice.providerId && build.model === choice.model;
        return (
          <li key={choice.providerId + ':' + choice.model}>
            <Button
              size="sm"
              disabled={pending}
              onClick={() =>
                setCurrent(paused ? { choice, estimate: build.paused, resume: build } : { choice })
              }
            >
              {t(paused ? 'memory.resume' : 'memory.use', {
                provider: choice.provider,
                model: choice.title,
              })}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
export function ProviderSearch({
  build,
  refresh,
}: {
  build: Build | null;
  refresh: () => Promise<void>;
}) {
  const { t } = useTranslation('settings');
  const providers = useQuery('providers.list', {});
  const models = useQuery('providers.models', { kind: 'embedding', enabledOnly: true });
  const review = useReview(async () => {
    await Promise.all([refresh(), providers.refetch(), models.refetch()]);
  });
  const ready = providers.status === 'ready' && models.status === 'ready';
  const choices = ready ? connectedChoices(providers.data ?? [], models.data ?? []) : [];
  return (
    <SettingRow
      id="providerSearch"
      below={
        <>
          {ready ? (
            <ChoiceList choices={choices} build={build} review={review} />
          ) : (
            <QueryNotice query={providers.status === 'ready' ? models : providers} />
          )}
          {review.failure && (
            <p role="alert" className="text-xs text-danger">
              {t(`memory.${review.failure}`)}
            </p>
          )}
          <ReviewDialog review={review} />
        </>
      }
    />
  );
}
