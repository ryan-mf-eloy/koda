import { useTranslation } from 'react-i18next';
import { Dialog } from '@/design-system/primitives';
import { emptyDraft } from '../lib/mcp';
import { useIntegrations } from '../store';
import { McpEditor } from './mcp/McpEditor';

export function AddMcpServerDialog() {
  const { t } = useTranslation('integrations');
  const open = useIntegrations((state) => state.mcpDialogOpen);
  const name = useIntegrations((state) => state.mcpPrefill);
  const setOpen = useIntegrations((state) => state.setMcpDialogOpen);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => setOpen(next)}
      title={t('mcpDialog.title')}
      description={t('mcpDialog.description')}
      size="lg"
      closeLabel={t('common:actions.close')}
    >
      {open && <McpEditor initial={{ ...emptyDraft(), name }} onClose={() => setOpen(false)} />}
    </Dialog>
  );
}
