import { PlugZap } from 'lucide-react';
import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, toast } from '@/design-system/primitives';
import {
  draftEndpoint,
  emptyDraft,
  isDraftComplete,
  simulateMcpTest,
  type McpDraft,
  type McpTestResult,
} from '../lib/mcp';
import { useIntegrations } from '../store';
import { McpServerForm } from './McpServerForm';
import { McpTestResultView } from './McpTestResultView';

const TEST_MS = 900;

/** Name, transport, command or URL, env vars and a simulated connection test. */
export function AddMcpServerDialog() {
  const { t } = useTranslation('integrations');
  const open = useIntegrations((state) => state.mcpDialogOpen);
  const prefill = useIntegrations((state) => state.mcpPrefill);
  const setOpen = useIntegrations((state) => state.setMcpDialogOpen);
  const addMcp = useIntegrations((state) => state.addMcp);

  const [wasOpen, setWasOpen] = useState(false);
  const [draft, setDraft] = useState<McpDraft>(emptyDraft);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<McpTestResult | null>(null);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDraft({ ...emptyDraft(), name: prefill });
      setTesting(false);
      setResult(null);
    }
  }

  const finishTest = useEffectEvent(() => {
    setResult(simulateMcpTest(draft));
    setTesting(false);
  });

  useEffect(() => {
    if (!testing) return;
    const timer = window.setTimeout(finishTest, TEST_MS);
    return () => window.clearTimeout(timer);
  }, [testing]);

  const change = (next: McpDraft) => {
    setDraft(next);
    setResult(null);
  };

  const complete = isDraftComplete(draft);

  const save = () => {
    const tested = result ?? simulateMcpTest(draft);
    const name = draft.name.trim();
    addMcp({
      id: `mcp-${name}-${Date.now()}`,
      name,
      transport: draft.transport,
      endpoint: draftEndpoint(draft),
      status: tested.ok ? 'running' : 'error',
      toolCount: tested.ok ? tested.tools.length : 0,
      tools: tested.ok ? tested.tools.map((tool) => tool.name) : undefined,
      error: tested.ok ? undefined : tested.error,
      env: draft.env.filter((row) => row.key).map(({ key, value }) => ({ key, value })),
    });
    setOpen(false);
    toast({ tone: 'success', title: t('toast.mcpAdded', { name }) });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => setOpen(next)}
      title={t('mcpDialog.title')}
      description={t('mcpDialog.description')}
      size="md"
      closeLabel={t('common:actions.close')}
      footer={
        <>
          <Button
            variant="secondary"
            className="mr-auto"
            icon={<PlugZap strokeWidth={1.75} />}
            loading={testing}
            disabled={!complete || testing}
            onClick={() => {
              setResult(null);
              setTesting(true);
            }}
          >
            {testing ? t('mcpDialog.testing') : t('mcpDialog.test')}
          </Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {t('common:actions.cancel')}
          </Button>
          <Button variant="primary" disabled={!complete || testing} onClick={save}>
            {t('mcpDialog.add')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <McpServerForm draft={draft} onChange={change} onSubmit={() => complete && save()} />
        <McpTestResultView result={result} />
      </div>
    </Dialog>
  );
}
