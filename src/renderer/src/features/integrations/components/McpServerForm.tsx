import { Globe, SquareTerminal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Field, Input, SegmentedControl } from '@/design-system/primitives';
import { isValidServerName, isValidUrl, type McpDraft, type McpTransport } from '../lib/mcp';
import { EnvVarRows } from './EnvVarRows';

export interface McpServerFormProps {
  draft: McpDraft;
  onChange: (draft: McpDraft) => void;
  onSubmit: () => void;
}

/** Fields of the "Add MCP server" dialog. */
export function McpServerForm({ draft, onChange, onSubmit }: McpServerFormProps) {
  const { t } = useTranslation('integrations');
  const set = (patch: Partial<McpDraft>) => onChange({ ...draft, ...patch });
  const nameInvalid = draft.name.length > 0 && !isValidServerName(draft.name);
  const urlInvalid = draft.url.length > 0 && !isValidUrl(draft.url);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <Field label={t('mcpDialog.name')} error={nameInvalid ? t('mcpDialog.nameError') : undefined}>
        <Input
          autoFocus
          value={draft.name}
          placeholder="acme-db"
          spellCheck={false}
          onChange={(event) => set({ name: event.target.value })}
          className="font-mono"
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-secondary">{t('mcpDialog.transport')}</span>
        <SegmentedControl<McpTransport>
          fullWidth
          value={draft.transport}
          onValueChange={(transport) => set({ transport })}
          aria-label={t('mcpDialog.transport')}
          options={[
            {
              value: 'stdio',
              label: t('mcpDialog.stdio'),
              icon: <SquareTerminal strokeWidth={1.75} />,
            },
            { value: 'http', label: t('mcpDialog.http'), icon: <Globe strokeWidth={1.75} /> },
          ]}
        />
      </div>
      {draft.transport === 'stdio' ? (
        <div className="grid grid-cols-[2fr_3fr] gap-3">
          <Field label={t('mcpDialog.command')}>
            <Input
              value={draft.command}
              placeholder="npx"
              spellCheck={false}
              onChange={(event) => set({ command: event.target.value })}
              className="font-mono"
            />
          </Field>
          <Field label={t('mcpDialog.args')} optional optionalLabel={t('common:optional')}>
            <Input
              value={draft.args}
              placeholder="-y @acme/mcp-server"
              spellCheck={false}
              onChange={(event) => set({ args: event.target.value })}
              className="font-mono"
            />
          </Field>
        </div>
      ) : (
        <Field label={t('mcpDialog.url')} error={urlInvalid ? t('mcpDialog.urlError') : undefined}>
          <Input
            value={draft.url}
            placeholder="https://mcp.acme.dev/v1"
            spellCheck={false}
            onChange={(event) => set({ url: event.target.value })}
            className="font-mono"
          />
        </Field>
      )}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-medium text-fg-secondary">{t('mcpDialog.env')}</span>
          <span className="text-2xs text-fg-muted">{t('common:optional')}</span>
        </div>
        <EnvVarRows rows={draft.env} onChange={(env) => set({ env })} />
        <p className="text-xs text-fg-muted">{t('mcpDialog.envHint')}</p>
      </div>
      <button type="submit" hidden aria-hidden tabIndex={-1} />
    </form>
  );
}
