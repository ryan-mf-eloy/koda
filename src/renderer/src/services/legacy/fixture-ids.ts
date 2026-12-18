import {
  fixtureEntityId,
  fixtureModelId,
  fixtureSlug,
  type FixturePrefix,
} from '../mock-core/fixture-aliases';
import { KODA_TARGET } from '../target';

/** The fixture slug the legacy screens use for a mock Core id (web), else the id itself. */
export function legacyEntityId(id: string): string {
  if (KODA_TARGET !== 'web') return id;
  return fixtureSlug(id);
}

/** `/chat/cnv_…` → `/chat/<slug>` on the web target (see `legacyEntityId`). */
export function legacyRoute(href: string): string {
  if (KODA_TARGET !== 'web') return href;
  return href.replace(/\b(agt|cnv|rep|wtr)_[0-9A-HJKMNP-TV-Z]{26}\b/g, (id) => legacyEntityId(id));
}

/** The mock Core id of a fixture slug (web), else the id itself: the inverse of `legacyEntityId`. */
export function coreEntityId(prefix: FixturePrefix, id: string): string {
  if (KODA_TARGET !== 'web' || id.startsWith(`${prefix}_`)) return id;
  return fixtureEntityId(prefix, id);
}

/** The fixture slug of a mock Core model id (`prv_…:claude-opus-5-5`, web), else the id itself. */
export function legacyModelId(id: string): string {
  return legacyEntityId(id);
}

/** The mock Core model id of a fixture model slug (web), else the id itself. */
export function coreModelId(id: string): string {
  if (KODA_TARGET !== 'web' || id.startsWith('prv_')) return id;
  return fixtureModelId(id);
}
