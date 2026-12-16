import { useTranslation } from 'react-i18next';
import { Button, Field, Input, Timestamp, toast } from '@/design-system/primitives';
import { useCommand } from '@/services/data/hooks';
import { translateMessage } from '@/shared/i18n/translate-message';
import type { FlowEvent } from '../lib/flow';
import { httpsLink } from '../lib/connection';
import { ConnectingStep } from './ConnectingStep';

interface Props {
  flowId: string;
  event?: FlowEvent;
  brand: string;
  name: string;
}
export function ConnectionProgress({ flowId, event, brand, name }: Props) {
  const { t } = useTranslation('integrations');
  const naming = useCommand('integrations.nameAccount');
  if (event?.state === 'needs-name')
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          void naming.run({
            flowId,
            name: String(values.get('name')).trim(),
            handle: String(values.get('handle')).trim(),
          });
        }}
      >
        <Field label={t('core.name')}>
          <Input name="name" required maxLength={256} />
        </Field>
        <Field label={t('core.handle')}>
          <Input name="handle" maxLength={512} />
        </Field>
        {naming.error ? <p role="alert">{translateMessage(naming.error.messageRef)}</p> : null}
        <Button type="submit" variant="primary" loading={naming.state === 'pending'}>
          {t('common:actions.save')}
        </Button>
      </form>
    );
  if (event?.state === 'needs-client') return <ClientRegistration flowId={event.authFlowId} />;
  if (event?.state === 'awaiting-user' && event.deviceCode) {
    const { userCode, verificationUri, expiresAt } = event.deviceCode;
    const link = httpsLink(verificationUri);
    if (!link) return <p role="alert">{translateMessage({ key: 'net.blocked_scheme' })}</p>;
    return (
      <div className="flex flex-col gap-3 text-center" aria-live="polite">
        <code className="text-lg select-text">{userCode}</code>
        <span>
          {t('core.expires')} <Timestamp date={expiresAt} />
        </span>
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(userCode);
              toast({ title: t('core.copied') });
            } catch {
              toast({ title: t('core.copyFailed'), tone: 'danger' });
            }
          }}
        >
          {t('core.copy')}
        </Button>
        <Button asChild variant="primary">
          <a href={link.href} rel="noreferrer" target="_blank">
            {t('core.open', { host: link.host })}
          </a>
        </Button>
      </div>
    );
  }
  return (
    <ConnectingStep
      name={name}
      brand={brand}
      state={
        event?.state === 'awaiting-user' || event?.state === 'probing-identity'
          ? event.state
          : undefined
      }
    />
  );
}

function ClientRegistration({ flowId }: { flowId: string }) {
  const { t } = useTranslation('integrations');
  const provide = useCommand('mcp.provideAuthClient');
  const create = useCommand('secrets.createForm');
  const submit = useCommand('secrets.submitRequested');
  const cancel = useCommand('secrets.cancelRequested');
  const failure = provide.error ?? create.error ?? submit.error;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const clientId = form.querySelector<HTMLInputElement>('input[name=clientId]')?.value.trim();
        const password = form.querySelector<HTMLInputElement>('input[name=clientSecret]');
        if (!clientId || !password) return;
        const value = password.value;
        password.value = '';
        if (!value) {
          await provide.run({ flowId, clientId });
          return;
        }
        const purposeKey = 'integrations.mcpManage.secret';
        const request = await create.run({
          purposeKey,
          fields: [
            {
              name: 'value',
              label: 'MCP',
              labelKey: purposeKey,
              kind: 'secret',
              secretKind: 'generic',
              required: true,
            },
          ],
          target: { kind: 'mcp', id: flowId },
        });
        if (!request) return;
        const { requestId } = request;
        if (
          !(await submit.run({ requestId, value })) ||
          !(await provide.run({ flowId, clientId, secretFormId: requestId as `sfm_${string}` }))
        )
          await cancel.run({ requestId });
      }}
    >
      <Field label={t('core.client')}>
        <Input name="clientId" required autoComplete="off" />
      </Field>
      <Field label={t('core.clientSecret')}>
        <Input type="password" name="clientSecret" autoComplete="off" />
      </Field>
      {failure ? <p role="alert">{translateMessage(failure.messageRef)}</p> : null}
      <Button
        type="submit"
        loading={[provide, create, submit].some((command) => command.state === 'pending')}
      >
        {t('common:actions.save')}
      </Button>
    </form>
  );
}
