import { SeriesChart } from './SeriesChart';
import type { CartesianChartProps } from './types';

export type AreaChartProps = CartesianChartProps;

/** Lines with gradient-filled areas, for volumes over time. */
export function AreaChart(props: AreaChartProps) {
  return <SeriesChart {...props} variant="area" />;
}
