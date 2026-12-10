import { create } from 'zustand';
import type { ReportRange } from '@/domain';
import type { ReportFilters, UsageMetric } from './report-utils';

export interface AlertRule {
  enabled: boolean;
  /** 0–1. */
  threshold: number;
}

interface ReportsState {
  range: ReportRange;
  filters: ReportFilters;
  metric: UsageMetric;
  /** Overrides the budget from the report once the user sets one. */
  budgetUsd?: number;
  alerts: Record<string, AlertRule>;
  budgetDialogOpen: boolean;
  setBudgetDialogOpen: (open: boolean) => void;
  setRange: (range: ReportRange) => void;
  setFilter: (key: keyof ReportFilters, value: string | undefined) => void;
  clearFilters: () => void;
  setMetric: (metric: UsageMetric) => void;
  setBudget: (usd: number) => void;
  setAlert: (providerId: string, rule: Partial<AlertRule>) => void;
}

export const defaultAlert: AlertRule = { enabled: true, threshold: 0.8 };

/** View state of the Reports page; survives navigating away and back. */
export const useReportsStore = create<ReportsState>((set) => ({
  range: '30d',
  filters: {},
  metric: 'tokens',
  alerts: {},
  budgetDialogOpen: false,
  setBudgetDialogOpen: (budgetDialogOpen) => set({ budgetDialogOpen }),
  setRange: (range) => set({ range }),
  setFilter: (key, value) => set((state) => ({ filters: { ...state.filters, [key]: value } })),
  clearFilters: () => set({ filters: {} }),
  setMetric: (metric) => set({ metric }),
  setBudget: (budgetUsd) => set({ budgetUsd }),
  setAlert: (providerId, rule) =>
    set((state) => ({
      alerts: {
        ...state.alerts,
        [providerId]: { ...(state.alerts[providerId] ?? defaultAlert), ...rule },
      },
    })),
}));
