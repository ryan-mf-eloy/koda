import { useTranslation } from 'react-i18next';
import type { AgentToolGrant } from '@/domain';
import { BrandIcon, brandLabel } from '@/design-system/brands';
import { SegmentedControl, Switch } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';

export interface ToolGrantRowProps {
  grant: AgentToolGrant;
  onChange: (grant: AgentToolGrant) => void;
  name?: string;
  /** BrandIcon key; defaults to the integration id. */
  brand?: string;
  account?: string;
  /** Integration needs reconnecting. */
  warning?: string;
}

/** Brand glyph, name/account, access segmented control and the "Ask before acting" switch. */
export function ToolGrantRow({
  grant,
  onChange,
  name,
  brand,
  account,
  warning,
}: ToolGrantRowProps) {
  const { t } = useTranslation('agents');
  const label = name ?? brandLabel(brand ?? grant.integrationId);
  const off = grant.access === 'off';
  return (
    <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
      <div className="flex min-w-40 flex-1 items-center gap-3">
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-md border border-line bg-inset',
            off ? 'text-fg-muted' : 'text-fg',
          )}
        >
          <BrandIcon brand={brand ?? grant.integrationId} size={16} label={null} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className={cn('truncate text-sm', off && 'text-fg-muted')}>{label}</span>
          {warning ? (
            <span className="truncate text-xs text-warning">{warning}</span>
          ) : account ? (
            <span className="truncate text-xs text-fg-muted">{account}</span>
          ) : null}
        </span>
      </div>
      <SegmentedControl<AgentToolGrant['access']>
        size="sm"
        aria-label={t('tools.accessFor', { name: label })}
        value={grant.access}
        onValueChange={(access) => onChange({ ...grant, access })}
        options={[
          { value: 'off', label: t('tools.access.off') },
          { value: 'read', label: t('tools.access.read') },
          { value: 'write', label: t('tools.access.write') },
        ]}
      />
      <Switch
        size="sm"
        disabled={off}
        checked={grant.requiresApproval && !off}
        onCheckedChange={(requiresApproval) => onChange({ ...grant, requiresApproval })}
        label={<span className="text-xs text-fg-secondary">{t('tools.ask')}</span>}
      />
    </div>
  );
}
