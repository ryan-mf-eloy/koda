import { useTranslation } from 'react-i18next';
import { Field, Input, Button, toast, Select } from '@/design-system/primitives';
import { translateMessage } from '@/shared/i18n/translate-message';
import type { ConnectMethod } from '@/services/integrations';
import type { CatalogueItem } from '@/services/integrations';
import { httpsLink } from '../lib/connection';

interface Props {
  method: ConnectMethod;
  integration: CatalogueItem;
  accountId?: string;
}
export function ConnectionFields({ method, integration, accountId }: Props) {
  const { t } = useTranslation('integrations');
  const guide = httpsLink(method.guideUrl);
  const previous = integration.accounts.find((row) => row.id === accountId);
  const fields = method.fields ?? [];
  const customSite =
    ['github', 'gitlab', 'datadog'].includes(integration.id) && method.type !== 'cli';
  return (
    <div className="flex flex-col gap-3">
      {method.detected ? <p>{method.detected}</p> : null}
      {method.scopes?.length ? (
        <p className="text-sm text-fg-muted">{method.scopes.join(', ')}</p>
      ) : null}
      {fields
        .filter((field) => !(field.name === 'region' && integration.regions?.length))
        .map((field) => (
          <Field key={field.name} label={translateMessage(field.label)}>
            <Input
              name={field.name}
              required={field.required}
              type={field.secret ? 'password' : 'text'}
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
        ))}
      {customSite && !fields.some((field) => field.name === 'baseUrl') ? (
        <Field label={t('core.baseUrl')}>
          <Input name="baseUrl" type="url" defaultValue={previous?.site} />
        </Field>
      ) : null}
      {integration.regions?.length ? (
        <Field label={t('core.region')}>
          <Select
            name="region"
            defaultValue={previous?.region ?? integration.regions[0]?.id}
            options={integration.regions.map((region) => ({
              value: region.id,
              label: region.label,
            }))}
          />
        </Field>
      ) : null}
      {guide ? (
        <Button asChild size="sm" variant="secondary">
          <a href={guide.href} target="_blank" rel="noreferrer">
            {t('core.guide')}
          </a>
        </Button>
      ) : null}
      {method.manifest ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(method.manifest ?? '');
              toast({ title: t('core.copied') });
            } catch {
              toast({ title: t('core.copyFailed'), tone: 'danger' });
            }
          }}
        >
          {t('core.manifest')}
        </Button>
      ) : null}
    </div>
  );
}
