import { useTranslation } from 'react-i18next';
import { Button, Field, Input, SegmentedControl, Select, Switch } from '@/design-system/primitives';
import { usePagedQuery } from '@/services';
import { isValidServerName, isValidUrl, type McpDraft } from '../lib/mcp';
import { EnvVarRows } from './EnvVarRows';
import { McpLaunch } from './mcp/McpLaunch';
import { McpSecret } from './mcp/McpSecret';

export interface McpServerFormProps {
  draft: McpDraft;
  onChange: (draft: McpDraft) => void;
}
function AgentScope({ value, select }: { value: string; select: (id: string) => void }) {
  const { t } = useTranslation('integrations');
  const list = usePagedQuery('agents.list', {});
  if (list.status === 'error')
    return <Button onClick={() => void list.refetch()}>{t('common:actions.retry')}</Button>;
  if (list.status === 'unavailable') return <p>{t('common:coming_soon')}</p>;
  return (
    <>
      <Select
        aria-label={t('mcpManage.agent')}
        value={value}
        options={list.items.map((row) => ({ value: row.id, label: row.name }))}
        onValueChange={select}
        placeholder={t('mcpManage.agent')}
      />
      {list.hasMore && <Button onClick={() => void list.fetchNext()}>{t('mcpManage.more')}</Button>}
    </>
  );
}
export function McpServerForm({ draft, onChange }: McpServerFormProps) {
  const { t } = useTranslation('integrations');
  const set = (patch: Partial<McpDraft>) => onChange({ ...draft, ...patch });
  const { scope } = draft;
  return (
    <>
      <Field
        label={t('mcpDialog.name')}
        error={draft.name && !isValidServerName(draft.name) ? t('mcpDialog.nameError') : undefined}
      >
        <Input
          autoFocus
          value={draft.name}
          placeholder="acme-db"
          spellCheck={false}
          onChange={(e) => set({ name: e.target.value })}
        />
      </Field>
      <SegmentedControl
        fullWidth
        value={scope.kind}
        aria-label={t('mcpManage.scope')}
        options={(['workspace', 'agent', 'project'] as const).map((value) => ({
          value,
          label: t('mcpManage.' + value),
        }))}
        onValueChange={(kind) => set({ scope: kind === 'workspace' ? { kind } : { kind, id: '' } })}
      />
      {scope.kind === 'agent' && (
        <AgentScope value={scope.id} select={(id) => set({ scope: { kind: 'agent', id } })} />
      )}
      {scope.kind === 'project' && (
        <Field label={t('mcpManage.projectId')}>
          <Input
            value={scope.id}
            onChange={(e) => set({ scope: { kind: 'project', id: e.target.value } })}
          />
        </Field>
      )}
      <SegmentedControl
        fullWidth
        aria-label={t('mcpDialog.transport')}
        value={draft.transport}
        options={(['stdio', 'http'] as const).map((value) => ({
          value,
          label: t('mcpDialog.' + value),
        }))}
        onValueChange={(transport) => set({ transport })}
      />
      {draft.transport === 'stdio' ? (
        <McpLaunch draft={draft} set={set} />
      ) : (
        <>
          <Switch
            label={t('mcpManage.isSecret') + ' · ' + t('mcpDialog.url')}
            checked={draft.secretUrl}
            onCheckedChange={(secretUrl) => set({ secretUrl, url: '', urlSet: false })}
          />
          {draft.secretUrl ? (
            <McpSecret
              name="url"
              set={draft.urlSet}
              onReplace={() => set({ urlSet: false })}
              label={t('mcpDialog.url')}
            />
          ) : (
            <Field
              label={t('mcpDialog.url')}
              error={draft.url && !isValidUrl(draft.url) ? t('mcpDialog.urlError') : undefined}
            >
              <Input
                spellCheck={false}
                placeholder="https://mcp.acme.dev/v1"
                value={draft.url}
                onChange={(e) => set({ url: e.target.value })}
              />
            </Field>
          )}
          <SegmentedControl
            aria-label={t('mcpManage.auth')}
            value={draft.authKind}
            options={(['none', 'oauth', 'headers'] as const).map((value) => ({
              value,
              label: t('mcpManage.' + value),
            }))}
            onValueChange={(authKind) => set({ authKind })}
          />
          {draft.authKind === 'headers' && (
            <EnvVarRows
              kind="headers"
              rows={draft.headers}
              onChange={(headers) => set({ headers })}
            />
          )}
        </>
      )}
    </>
  );
}
