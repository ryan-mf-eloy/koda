import { Command } from 'cmdk';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ProviderIcon } from '@/design-system/brands';
import { Button, Popover, SegmentedControl } from '@/design-system/primitives';
import type { Model, ReasoningEffort } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useChat } from '../chat-context';

const efforts: ReasoningEffort[] = ['low', 'medium', 'high', 'max'];

/** "$" … "$$$$" from the output price; local models are free. */
export function priceTier(model: Model): string {
  if (model.tier === 'local') return '';
  const price = model.outputPricePerMTok;
  return price < 2 ? '$' : price < 10 ? '$$' : price < 40 ? '$$$' : '$$$$';
}

export interface ModelPickerProps {
  modelId: string;
  effort: ReasoningEffort;
  onModelChange: (modelId: string) => void;
  onEffortChange: (effort: ReasoningEffort) => void;
}

/** Model picker grouped by provider, with search and a reasoning effort selector. */
export function ModelPicker({ modelId, effort, onModelChange, onEffortChange }: ModelPickerProps) {
  const { t } = useTranslation('chat');
  const { providers } = useChat();
  const [open, setOpen] = useState(false);
  const usable = providers.filter((provider) => provider.status !== 'disconnected');
  const provider = providers.find((p) => p.models.some((m) => m.id === modelId));
  const model = provider?.models.find((m) => m.id === modelId);

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      side="top"
      align="end"
      className="w-80 p-0"
      trigger={
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('composer.model', { model: model?.name ?? modelId })}
          className="h-control-md max-w-56 gap-1.5 px-2"
          icon={
            provider ? <ProviderIcon brand={provider.brand} size={14} label={null} /> : undefined
          }
          iconRight={<ChevronDown strokeWidth={1.75} className="size-3 opacity-60" />}
        >
          <span className="truncate">{model?.name ?? modelId}</span>
          <span className="text-fg-muted">{t(`common:effort.${effort}`)}</span>
        </Button>
      }
    >
      <Command loop label={t('composer.modelTitle')}>
        <div className="flex h-10 items-center gap-2 border-b border-line px-3">
          <Search strokeWidth={1.75} className="size-4 text-fg-muted" />
          <Command.Input
            autoFocus
            placeholder={t('composer.searchModels')}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-faint"
          />
        </div>
        <Command.List className="max-h-80 overflow-y-auto p-1 [&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:items-center [&_[cmdk-group-heading]]:gap-1.5 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-fg-muted">
          <Command.Empty className="px-2 py-6 text-center text-sm text-fg-muted">
            {t('common:state.noResults')}
          </Command.Empty>
          {usable.map((p) => (
            <Command.Group
              key={p.id}
              heading={
                <>
                  <ProviderIcon brand={p.brand} size={12} label={null} />
                  {p.name}
                </>
              }
            >
              {p.models
                .filter((m) => m.enabled)
                .map((m) => (
                  <Command.Item
                    key={m.id}
                    value={`${p.name} ${m.name} ${m.slug}`}
                    onSelect={() => {
                      onModelChange(m.id);
                      setOpen(false);
                    }}
                    className="flex h-row cursor-default items-center gap-2 rounded-md px-2 text-sm data-[selected=true]:bg-hover"
                  >
                    <span className="min-w-0 flex-1 truncate text-fg">{m.name}</span>
                    <span className="text-xs text-fg-muted">{t(`composer.tier.${m.tier}`)}</span>
                    <span className="w-8 text-right font-mono text-2xs text-fg-faint">
                      {priceTier(m)}
                    </span>
                    <Check
                      strokeWidth={1.75}
                      className={cn(
                        'size-3.5 text-fg',
                        m.id === modelId ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                  </Command.Item>
                ))}
            </Command.Group>
          ))}
        </Command.List>
      </Command>
      <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2">
        <span className="text-xs font-medium text-fg-secondary">{t('composer.effort')}</span>
        <SegmentedControl
          size="sm"
          aria-label={t('composer.effort')}
          value={effort}
          onValueChange={onEffortChange}
          options={efforts.map((value) => ({ value, label: t(`common:effort.${value}`) }))}
        />
      </div>
    </Popover>
  );
}
