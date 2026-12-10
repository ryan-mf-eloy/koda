import { useCallback } from 'react';
import { useWorkflowStore } from '../store/workflow-store';
import { labelHue } from './meta';

/** Hue of a label by name: the catalogue's colour, or a stable fallback for unknown names. */
export function useLabelHue(): (name: string) => number {
  const labels = useWorkflowStore((state) => state.labels);
  return useCallback((name: string) => labelHue(name, labels), [labels]);
}
