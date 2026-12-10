import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Integration } from '@/domain';
import { Badge, Switch } from '@/design-system/primitives';
import { useCatalogText } from '../lib/use-catalog-text';
import { useIntegrations } from '../store';
import { DrawerSection } from './DrawerSection';

export interface PermissionsSectionProps {
  integration: Integration;
}

/** Scopes as switch rows; risky ones are flagged. */
export function PermissionsSection({ integration }: PermissionsSectionProps) {
  const { t } = useTranslation('integrations');
  const text = useCatalogText();
  const toggleScope = useIntegrations((state) => state.toggleScope);
  const granted = integration.scopes.filter((scope) => scope.granted).length;

  return (
    <DrawerSection
      title={t('drawer.permissions')}
      meta={t('drawer.permissionsCount', { granted, total: integration.scopes.length })}
    >
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
        {integration.scopes.map((scope) => {
          const id = `scope-${integration.id}-${scope.id}`;
          return (
            <li key={scope.id} className="flex items-start gap-3 px-3 py-2.5">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <label htmlFor={id} className="flex items-center gap-1.5 text-sm font-medium">
                  {text.scope(integration.id, scope).label}
                  {scope.risky ? (
                    <Badge tone="warning" size="sm" className="gap-1">
                      <TriangleAlert strokeWidth={1.75} className="size-2.5" />
                      {t('risky')}
                    </Badge>
                  ) : null}
                </label>
                <span className="text-xs text-fg-muted">
                  {text.scope(integration.id, scope).description}
                </span>
              </div>
              <Switch
                id={id}
                size="sm"
                className="mt-0.5"
                checked={scope.granted}
                onCheckedChange={() => toggleScope(integration.id, scope.id)}
              />
            </li>
          );
        })}
      </ul>
    </DrawerSection>
  );
}
