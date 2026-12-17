import { integrations } from '../../mocks/integrations';
import { agents as legacyAgents } from '../../mocks/agents';
import { providers as legacyProviders } from '../../mocks/providers';
import { conversations as legacyConversations, repos as legacyRepos } from '../../mocks/workspace';
import { fixtureId } from '../mock-core/kernel';
import { KODA_TARGET } from '../target';

/**
 * Web target only: the mock Core serves the legacy fixtures under contract ids
 * (`fixtureId('agt', 'nova')`), while screens that have not migrated yet (chat until M3, tasks
 * until M7…) still route by the fixture slug. This maps one to the other so a Core-backed list can
 * link into an unmigrated screen. Desktop and PWA have no fixtures: the id is returned as is.
 */
let table: Map<string, string> | undefined;
/** Fixture model slug → mock Core model id (`claude-opus-5-5` → `prv_…:claude-opus-5-5`). */
let models: Map<string, string> | undefined;

function aliases(): Map<string, string> {
  if (table) return table;
  table = new Map();
  for (const row of integrations) {
    for (const account of row.accounts) table.set(fixtureId('acc', account.id), account.id);
  }
  for (const agent of legacyAgents) table.set(fixtureId('agt', agent.id), agent.id);
  for (const row of legacyConversations) table.set(fixtureId('cnv', row.id), row.id);
  for (const repo of legacyRepos) {
    table.set(fixtureId('rep', repo.id), repo.id);
    for (const tree of repo.worktrees) table.set(fixtureId('wtr', tree.id), tree.id);
  }
  for (const row of legacyProviders) table.set(fixtureId('prv', row.id), row.id);
  models = new Map();
  for (const row of legacyProviders) {
    for (const model of row.models) {
      const core = `${fixtureId('prv', row.id)}:${model.slug}`;
      table.set(core, model.id);
      models.set(model.id, core);
    }
  }
  return table;
}

/** The fixture slug the legacy screens use for a mock Core id (web), else the id itself. */
export function legacyEntityId(id: string): string {
  if (KODA_TARGET !== 'web') return id;
  return aliases().get(id) ?? id;
}

/** `/chat/cnv_…` → `/chat/<slug>` on the web target (see `legacyEntityId`). */
export function legacyRoute(href: string): string {
  if (KODA_TARGET !== 'web') return href;
  return href.replace(/\b(agt|cnv|rep|wtr)_[0-9A-HJKMNP-TV-Z]{26}\b/g, (id) => legacyEntityId(id));
}

/** The mock Core id of a fixture slug (web), else the id itself: the inverse of `legacyEntityId`. */
export function coreEntityId(prefix: 'agt' | 'cnv' | 'prv' | 'rep' | 'wtr', id: string): string {
  if (KODA_TARGET !== 'web' || id.startsWith(`${prefix}_`)) return id;
  const core = fixtureId(prefix, id);
  return aliases().has(core) ? core : id;
}

/** The fixture slug of a mock Core model id (`prv_…:claude-opus-5-5`, web), else the id itself. */
export function legacyModelId(id: string): string {
  return legacyEntityId(id);
}

/** The mock Core model id of a fixture model slug (web), else the id itself. */
export function coreModelId(id: string): string {
  if (KODA_TARGET !== 'web' || id.startsWith('prv_')) return id;
  aliases();
  return models?.get(id) ?? id;
}
