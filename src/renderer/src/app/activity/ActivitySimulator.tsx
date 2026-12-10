import { useActivitySimulator } from './use-activity-simulator';

/** Mounted once in the app: keeps agents visibly busy while the app runs on mock data. */
export function ActivitySimulator() {
  useActivitySimulator();
  return null;
}
