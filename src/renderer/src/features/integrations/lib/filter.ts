import type { Integration, IntegrationCategory } from '@/domain';

export type IntegrationsTab = 'all' | 'connected' | 'mcp';
export type CategoryFilter = 'all' | Exclude<IntegrationCategory, 'mcp'>;

/** Rail order. */
export const categories: CategoryFilter[] = [
  'all',
  'code',
  'communication',
  'productivity',
  'project',
  'data',
  'design',
];

export interface IntegrationFilter {
  tab: IntegrationsTab;
  category: CategoryFilter;
  query: string;
}

/** Connected or needing attention: anything the user has set up. */
export function isSetUp(integration: Integration): boolean {
  return integration.status !== 'available';
}

function matchesQuery(integration: Integration, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    integration.name.toLowerCase().includes(q) ||
    integration.brand.toLowerCase().includes(q) ||
    integration.description.toLowerCase().includes(q) ||
    integration.category.includes(q)
  );
}

function matchesTab(integration: Integration, tab: IntegrationsTab): boolean {
  return tab === 'connected' ? isSetUp(integration) : true;
}

/** Tab, category and search combine (AND). Popular first, then by name. */
export function filterIntegrations(list: Integration[], filter: IntegrationFilter): Integration[] {
  return list
    .filter(
      (integration) =>
        matchesTab(integration, filter.tab) &&
        (filter.category === 'all' || integration.category === filter.category) &&
        matchesQuery(integration, filter.query),
    )
    .sort(
      (a, b) =>
        Number(Boolean(b.popular)) - Number(Boolean(a.popular)) || a.name.localeCompare(b.name),
    );
}

/** Count per rail category for the current tab and search (ignores the selected category). */
export function categoryCounts(
  list: Integration[],
  filter: Omit<IntegrationFilter, 'category'>,
): Record<CategoryFilter, number> {
  const counts = Object.fromEntries(categories.map((category) => [category, 0])) as Record<
    CategoryFilter,
    number
  >;
  for (const integration of list) {
    if (!matchesTab(integration, filter.tab) || !matchesQuery(integration, filter.query)) continue;
    counts.all += 1;
    if (integration.category in counts) counts[integration.category as CategoryFilter] += 1;
  }
  return counts;
}
