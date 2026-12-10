import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import {
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Field,
  Input,
  StatusDot,
} from '@/design-system/primitives';
import { simulateConnectionTest } from '../lib/connection';
import { defaultBaseUrl } from '../lib/catalog';
import { useProviders } from '../store';
import { PullModelField } from './PullModelField';
import { TestConnectionButton } from './TestConnectionButton';

export interface LocalConnectionCardProps {
  provider: Provider;
}

/** Local runtime (Ollama / LM Studio): base URL, detected models and "Pull a model". */
export function LocalConnectionCard({ provider }: LocalConnectionCardProps) {
  const { t } = useTranslation('providers');
  const setBaseUrl = useProviders((state) => state.setBaseUrl);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('connection.title')}</CardTitle>
        <span className="flex items-center gap-1.5 text-xs text-fg-muted">
          <StatusDot tone="success" size={6} />
          {t('local.detected', { count: provider.models.length })}
        </span>
      </CardHeader>
      <CardBody className="flex flex-col gap-4">
        <Field label={t('connection.baseUrl')} hint={t('local.baseUrlHint')}>
          <Input
            value={provider.baseUrl ?? ''}
            placeholder={defaultBaseUrl(provider.brand)}
            spellCheck={false}
            onChange={(event) => setBaseUrl(provider.id, event.target.value)}
            className="font-mono text-xs"
          />
        </Field>
        <PullModelField providerId={provider.id} />
        <TestConnectionButton
          resetKey={provider.baseUrl}
          run={() => simulateConnectionTest(provider)}
        />
      </CardBody>
    </Card>
  );
}
