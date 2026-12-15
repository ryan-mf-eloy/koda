import { CircleUserRound, KeyRound, LogIn } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { Button, SegmentedControl, Tooltip, toast } from '@/design-system/primitives';
import { ON_MOCK_CORE, supportsSubscription, useProfile } from '@/services';
import { useProviders } from '../store';

/**
 * The sign-in method of a connection card and the subscription account row (L04 §9 item 5).
 * Subscription (`cli`) credentials arrive with the CLI runtimes (M6): on a real Core "Subscription"
 * is shown disabled as coming soon, and the card shows the method the Core reports. The web mock
 * keeps the UI demo: the method switches locally and "Switch account" answers with a toast.
 */

/** The method the card shows: the Core's, or on the web mock the one picked in the demo. */
export function useAuthView(provider: Provider): Provider['auth'] {
  const picked = useProviders((state) => state.authView[provider.id]);
  return ON_MOCK_CORE && picked ? picked : provider.auth;
}

export function AuthMethodControl({ provider }: { provider: Provider }) {
  const { t } = useTranslation('providers');
  const setAuthView = useProviders((state) => state.setAuthView);
  const auth = useAuthView(provider);
  if (!supportsSubscription(provider.brand) || provider.auth === 'local') return null;
  return (
    <SegmentedControl<Provider['auth']>
      size="sm"
      value={auth}
      onValueChange={(next) => setAuthView(provider.id, next)}
      aria-label={t('connection.method')}
      options={[
        {
          value: 'subscription',
          label: t('connection.subscription'),
          icon: <LogIn strokeWidth={1.75} />,
          ...(ON_MOCK_CORE ? {} : { disabled: true, disabledHint: t('common:coming_soon') }),
        },
        {
          value: 'api-key',
          label: t('connection.apiKey'),
          icon: <KeyRound strokeWidth={1.75} />,
        },
      ]}
    />
  );
}

/** The signed-in account of a subscription connection, with "Switch account". */
export function SubscriptionAccount({ provider }: { provider: Provider }) {
  const { t } = useTranslation('providers');
  const user = useProfile();
  const switchAccount = (
    <Button
      size="sm"
      variant="ghost"
      disabled={!ON_MOCK_CORE}
      onClick={() => toast({ title: t('toast.switchAccount') })}
    >
      {t('connection.switchAccount')}
    </Button>
  );
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line bg-inset px-3 py-2.5">
      <CircleUserRound strokeWidth={1.75} className="size-5 shrink-0 text-fg-muted" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{user.data?.email}</span>
        <span className="truncate text-xs text-fg-muted">
          {provider.plan
            ? t('connection.signedInPlan', { plan: provider.plan.name })
            : t('connection.signedIn')}
        </span>
      </div>
      {ON_MOCK_CORE ? (
        switchAccount
      ) : (
        <Tooltip content={t('common:coming_soon')}>
          <span>{switchAccount}</span>
        </Tooltip>
      )}
    </div>
  );
}
