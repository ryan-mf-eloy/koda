import { Ellipsis, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import {
  Badge,
  ConfirmDialog,
  IconButton,
  Menu,
  MenuItem,
  toast,
} from '@/design-system/primitives';
import { useProviders } from '../store';
import { ProviderGlyph } from './ProviderGlyph';
import { ProviderStatus } from './ProviderStatus';

export interface ProviderHeaderProps {
  provider: Provider;
}

/** Glyph, name, status, plan and the `⋯` menu (Remove). */
export function ProviderHeader({ provider }: ProviderHeaderProps) {
  const { t } = useTranslation('providers');
  const remove = useProviders((state) => state.remove);
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="flex items-center gap-3">
      <ProviderGlyph provider={provider} size="lg" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-center gap-2">
          <h2 className="truncate text-lg font-medium">{provider.name}</h2>
          <ProviderStatus provider={provider} />
          {provider.plan ? (
            <Badge size="sm" tone="ai">
              {provider.plan}
            </Badge>
          ) : null}
        </div>
        {provider.description ? (
          <p className="truncate text-sm text-fg-muted">{provider.description}</p>
        ) : null}
      </div>
      <Menu
        align="end"
        trigger={
          <IconButton label={t('detail.more', { name: provider.name })}>
            <Ellipsis strokeWidth={1.75} />
          </IconButton>
        }
      >
        <MenuItem
          tone="danger"
          icon={<Trash2 strokeWidth={1.75} />}
          onSelect={() => setConfirming(true)}
        >
          {t('detail.remove')}
        </MenuItem>
      </Menu>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('detail.removeTitle', { name: provider.name })}
        description={t('detail.removeDescription')}
        confirmLabel={t('common:actions.remove')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => {
          remove(provider.id);
          toast({ title: t('toast.removed', { name: provider.name }) });
        }}
      />
    </div>
  );
}
