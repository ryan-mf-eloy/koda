import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { McpServer } from '@/domain';
import { Button, Dialog } from '@/design-system/primitives';
import { formatTime } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { buildMcpLog } from '../lib/mcp';
import { clockNow } from '@/shared/live';

export interface McpLogDialogProps {
  server: McpServer | null;
  onClose: () => void;
}

/** Recent log output of one MCP server. */
export function McpLogDialog({ server, onClose }: McpLogDialogProps) {
  const { t, i18n } = useTranslation('integrations');
  const lines = server ? buildMcpLog(server) : [];
  const [now] = useState(clockNow);

  return (
    <Dialog
      open={server !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t('mcp.logTitle', { name: server?.name ?? '' })}
      size="lg"
      closeLabel={t('common:actions.close')}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t('common:actions.close')}
        </Button>
      }
    >
      <pre className="overflow-x-auto rounded-lg bg-inset p-3 font-mono text-xs leading-5">
        {lines.map((line, index) => (
          <div key={index} className="flex gap-3">
            <span className="shrink-0 text-fg-muted tabular">
              {formatTime(new Date(now - line.secondsAgo * 1000).toISOString(), i18n.language)}
            </span>
            <span
              className={cn(
                'whitespace-pre-wrap',
                line.level === 'error' ? 'text-danger' : 'text-fg-secondary',
              )}
            >
              {line.text}
            </span>
          </div>
        ))}
      </pre>
    </Dialog>
  );
}
