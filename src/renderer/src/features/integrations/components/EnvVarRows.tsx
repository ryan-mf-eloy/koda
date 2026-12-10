import { Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, IconButton, Input } from '@/design-system/primitives';
import type { McpDraft } from '../lib/mcp';

type EnvRow = McpDraft['env'][number];

export interface EnvVarRowsProps {
  rows: EnvRow[];
  onChange: (rows: EnvRow[]) => void;
}

let nextId = 1;

/** Key/value rows for a server's environment variables. */
export function EnvVarRows({ rows, onChange }: EnvVarRowsProps) {
  const { t } = useTranslation('integrations');
  const update = (id: string, patch: Partial<EnvRow>) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((row, index) => (
        <div key={row.id} className="flex items-center gap-1.5">
          <Input
            size="sm"
            aria-label={t('mcpDialog.envKey', { index: index + 1 })}
            placeholder="API_TOKEN"
            value={row.key}
            spellCheck={false}
            onChange={(event) =>
              update(row.id, { key: event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_') })
            }
            containerClassName="w-2/5"
            className="font-mono"
          />
          <Input
            size="sm"
            type="password"
            autoComplete="off"
            aria-label={t('mcpDialog.envValue', { index: index + 1 })}
            placeholder={t('mcpDialog.valuePlaceholder')}
            value={row.value}
            onChange={(event) => update(row.id, { value: event.target.value })}
            containerClassName="flex-1"
            className="font-mono"
          />
          <IconButton
            size="sm"
            label={t('mcpDialog.removeVar')}
            onClick={() => onChange(rows.filter((item) => item.id !== row.id))}
          >
            <X strokeWidth={1.75} />
          </IconButton>
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        className="self-start"
        icon={<Plus strokeWidth={1.75} />}
        onClick={() => onChange([...rows, { id: `env-new-${nextId++}`, key: '', value: '' }])}
      >
        {t('mcpDialog.addVar')}
      </Button>
    </div>
  );
}
