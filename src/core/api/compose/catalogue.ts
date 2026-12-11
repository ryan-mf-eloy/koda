import {
  createCatalogue,
  createResources,
  noCatalogueFetch,
  noModelDirectory,
  resourceDirs,
  type CatalogueFetch,
  type CatalogueModule,
  type ModelDirectory,
} from '../../catalogue';
import type { SettingsService } from '../../settings';
import type { Kernel } from './types';

/**
 * Step 2 of the M2 breakdown §2.5 (L04 §5.3): the catalogue, price rules and effort. The bundled
 * snapshot comes from `resources/` (packaged, or the source tree above this bundle); the
 * models.dev download is provider-net's (step 4, late) and the model rows are the providers
 * directory's (step 5, late): both read at call time, honest defaults until those land.
 */
export function buildCatalogue(
  k: Kernel,
  deps: {
    settings: SettingsService;
    fetch?: () => CatalogueFetch;
    directory?: () => ModelDirectory;
  },
): CatalogueModule {
  const read = deps.settings.settings;
  const fetch = deps.fetch ?? (() => noCatalogueFetch);
  const directory = deps.directory ?? (() => noModelDirectory);
  return createCatalogue({
    db: k.db,
    feed: k.feed,
    meta: k.meta,
    clock: k.clock,
    ids: k.ids,
    logger: k.logger,
    domainBus: k.domainBus,
    resources: createResources(resourceDirs(import.meta.url)),
    fetch: { fetchCatalogue: (request) => fetch().fetchCatalogue(request) },
    settings: {
      refreshHours: () => read.get('catalogue.refreshHours'),
      networkRefresh: () => read.get('catalogue.networkRefresh'),
    },
    directory: {
      brandConnection: (brand) => directory().brandConnection(brand),
      model: (modelId) => directory().model(modelId),
    },
  });
}
