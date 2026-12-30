import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const SIDEBAR_MIN = 220;
export const SIDEBAR_MAX = 420;
export const RIGHT_PANEL_MIN = 280;
export const RIGHT_PANEL_MAX = 640;

interface LayoutState {
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  rightPanelOpen: boolean;
  rightPanelWidth: number;
  searchOpen: boolean;
  /** The sidebar over the page of a narrow window. It never opens by itself. */
  sidebarSheet: boolean;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  toggleRightPanel: () => void;
  setRightPanelOpen: (open: boolean) => void;
  setRightPanelWidth: (width: number) => void;
  setSearchOpen: (open: boolean) => void;
  setSidebarSheet: (open: boolean) => void;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Window chrome state shared by the shell and every feature. */
export const useLayout = create<LayoutState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      sidebarWidth: 280,
      rightPanelOpen: true,
      rightPanelWidth: 360,
      searchOpen: false,
      sidebarSheet: false,
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setSidebarWidth: (width) => set({ sidebarWidth: clamp(width, SIDEBAR_MIN, SIDEBAR_MAX) }),
      toggleRightPanel: () => set((state) => ({ rightPanelOpen: !state.rightPanelOpen })),
      setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
      setRightPanelWidth: (width) =>
        set({ rightPanelWidth: clamp(width, RIGHT_PANEL_MIN, RIGHT_PANEL_MAX) }),
      setSearchOpen: (searchOpen) => set({ searchOpen }),
      setSidebarSheet: (sidebarSheet) => set({ sidebarSheet }),
    }),
    {
      name: 'koda.layout',
      partialize: ({ sidebarCollapsed, sidebarWidth, rightPanelOpen, rightPanelWidth }) => ({
        sidebarCollapsed,
        sidebarWidth,
        rightPanelOpen,
        rightPanelWidth,
      }),
    },
  ),
);
