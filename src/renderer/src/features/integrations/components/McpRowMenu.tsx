import { CirclePause, CirclePlay, Copy, Ellipsis, FileText, RotateCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { McpServer } from '@/domain';
import {
  ConfirmDialog,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  toast,
} from '@/design-system/primitives';
import { useIntegrations } from '../store';

export interface McpRowMenuProps {
  server: McpServer;
  onViewLog: (server: McpServer) => void;
}

const icon = { strokeWidth: 1.75 } as const;

/** `⋯` actions for one MCP server. */
export function McpRowMenu({ server, onViewLog }: McpRowMenuProps) {
  const { t } = useTranslation('integrations');
  const restartMcp = useIntegrations((state) => state.restartMcp);
  const removeMcp = useIntegrations((state) => state.removeMcp);
  const toggleMcp = useIntegrations((state) => state.toggleMcp);
  const stopped = server.status === 'stopped';
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      <Menu
        align="end"
        trigger={
          <IconButton label={t('mcp.actions', { name: server.name })} size="sm">
            <Ellipsis {...icon} />
          </IconButton>
        }
      >
        <MenuItem
          icon={stopped ? <CirclePlay {...icon} /> : <CirclePause {...icon} />}
          onSelect={() => toggleMcp(server.id)}
        >
          {stopped ? t('mcpRow.start') : t('mcpRow.stop')}
        </MenuItem>
        <MenuItem
          icon={<RotateCw {...icon} />}
          onSelect={() => {
            restartMcp(server.id);
            toast({ tone: 'success', title: t('toast.mcpRestarted', { name: server.name }) });
          }}
        >
          {t('mcp.restart')}
        </MenuItem>
        <MenuItem icon={<FileText {...icon} />} onSelect={() => onViewLog(server)}>
          {t('mcp.viewLog')}
        </MenuItem>
        <MenuItem
          icon={<Copy {...icon} />}
          onSelect={() => {
            void navigator.clipboard?.writeText(server.endpoint);
            toast({ title: t('toast.copied') });
          }}
        >
          {t('mcp.copyEndpoint')}
        </MenuItem>
        <MenuSeparator />
        <MenuItem tone="danger" icon={<Trash2 {...icon} />} onSelect={() => setConfirming(true)}>
          {t('common:actions.remove')}
        </MenuItem>
      </Menu>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('mcp.removeTitle', { name: server.name })}
        description={t('mcp.removeDescription')}
        confirmLabel={t('common:actions.remove')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => {
          removeMcp(server.id);
          toast({ title: t('toast.mcpRemoved', { name: server.name }) });
        }}
      />
    </>
  );
}
