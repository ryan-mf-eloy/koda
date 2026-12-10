import { Outlet } from 'react-router';
import { QuickSearch } from '@/features/search';
import { Sidebar } from '@/features/sidebar';
import { StatusBar } from '@/features/statusbar';
import { RightPanelProvider, RightPanelSlot } from '@/shared/layout';

/** Window frame: title bar, sidebar, page, contextual right panel and status bar. */
export function AppShell() {
  return (
    <RightPanelProvider>
      <div className="flex h-full flex-col bg-frame">
        <header className="h-titlebar shrink-0 drag-region" />
        <div className="flex min-h-0 flex-1">
          <Sidebar />
          <main className="min-w-0 flex-1 overflow-hidden rounded-xl bg-canvas">
            <Outlet />
          </main>
          <RightPanelSlot />
        </div>
        <StatusBar />
      </div>
      <QuickSearch />
    </RightPanelProvider>
  );
}
