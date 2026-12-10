import { Copy, Eye, EyeOff } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, IconButton, Input, toast } from '@/design-system/primitives';
import { webhookFor } from '../lib/draft';

export interface WebhookFieldsProps {
  automationId: string;
}

/** Generated URL with copy, and the signing secret behind a reveal. */
export function WebhookFields({ automationId }: WebhookFieldsProps) {
  const { t } = useTranslation('automations');
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const { url, secret } = webhookFor(automationId);

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    toast({ title: t('toast.copied'), tone: 'success', duration: 2000 });
  };

  return (
    <>
      <Field
        label={t('form.url')}
        hint={t('form.webhookHint', { payload: '{{event}}' })}
        htmlFor={`${id}-url`}
      >
        <Input
          id={`${id}-url`}
          readOnly
          value={url}
          className="font-mono text-xs"
          onFocus={(event) => event.currentTarget.select()}
          trailing={
            <IconButton
              label={t('form.copy')}
              size="sm"
              onClick={() => copy(url)}
              className="-mr-1.5"
            >
              <Copy strokeWidth={1.75} />
            </IconButton>
          }
        />
      </Field>
      <Field label={t('form.secret')} htmlFor={`${id}-secret`}>
        <Input
          id={`${id}-secret`}
          readOnly
          type={revealed ? 'text' : 'password'}
          value={secret}
          className="font-mono text-xs"
          trailing={
            <span className="-mr-1.5 flex">
              <IconButton
                label={revealed ? t('form.hide') : t('form.reveal')}
                size="sm"
                onClick={() => setRevealed((value) => !value)}
              >
                {revealed ? <EyeOff strokeWidth={1.75} /> : <Eye strokeWidth={1.75} />}
              </IconButton>
              <IconButton label={t('form.copy')} size="sm" onClick={() => copy(secret)}>
                <Copy strokeWidth={1.75} />
              </IconButton>
            </span>
          }
        />
      </Field>
    </>
  );
}
