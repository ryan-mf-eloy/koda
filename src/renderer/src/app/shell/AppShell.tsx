import { Outlet } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AgentImportReviewProvider } from '@/features/settings';
import { AgentImportReview, ArtifactViewerHost } from '@/features/agents';
import { InboxToasts } from '@/features/inbox';
import { QuickSearch } from '@/features/search';
import { StatusBar } from '@/features/statusbar';
import { RightPanelProvider } from '@/shared/layout';
import { RightPanel } from './RightPanel';
import { SidebarDock } from './SidebarDock';
import { TitleBar } from './TitleBar';
import { useOverlayPanel } from './use-overlay-panel';
import { useFirstRun } from '../data/use-first-run';
import { useFlushAnswersOnNavigate } from './use-flush-answers';
import { useShellHotkeys } from './use-shell-hotkeys';
import { useTabSync } from './use-tab-sync';
import { OVERLAY_BELOW, useWindowWidth } from './use-window-width';

/** Window frame: title bar, sidebar, page, contextual right panel and status bar. */
export function AppShell() {
  useFirstRun();
  return (
    <RightPanelProvider>
      <ShellFrame />
      <QuickSearch />
      <InboxToasts />
    </RightPanelProvider>
  );
}

function ShellFrame() {
  const { t } = useTranslation('sidebar');
  const overlay = useWindowWidth() < OVERLAY_BELOW;
  useOverlayPanel(overlay);
  useTabSync();
  useFlushAnswersOnNavigate();
  useShellHotkeys();

  return (
    <div className="flex h-full min-h-150 min-w-240 flex-col overflow-hidden bg-frame">
      <TitleBar />
      <div className="relative flex min-h-0 flex-1 pr-1">
        <SidebarDock />
        <main
          aria-label={t('shell.page')}
          className="relative min-w-0 flex-1 overflow-hidden rounded-xl border border-line bg-canvas"
        >
          <AgentImportReviewProvider Review={AgentImportReview}>
            <Outlet />
          </AgentImportReviewProvider>
        </main>
        <RightPanel overlay={overlay} />
      </div>
      <StatusBar />
      <ArtifactViewerHost />
    </div>
  );
}
