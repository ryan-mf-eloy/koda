import type { ReasoningEffort } from '@/domain';

export const efforts: ReasoningEffort[] = ['low', 'medium', 'high', 'max'];

export const effortIndex = (effort: ReasoningEffort): number => efforts.indexOf(effort);
export const effortAt = (index: number): ReasoningEffort =>
  efforts[Math.max(0, Math.min(efforts.length - 1, Math.round(index)))]!;
