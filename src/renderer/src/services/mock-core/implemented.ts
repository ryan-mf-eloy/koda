import type { ProcedurePath } from '../procedures';

/**
 * Every procedure the mock Core serves, with the contract version it appeared in (`meta[path].since`).
 * The mock advertises exactly these in `system.hello` `capabilities` (`path@since`); anything else
 * fails `rpc.not_found` and the data layer shows "Coming soon" (L30 §5.6). The contract suite runs
 * each of them against the mock and a real Core and checks the `since` values against `meta`
 * (L28 §5.4).
 */
export const MOCK_IMPLEMENTED = {
  'system.ping': '0.1',
  'system.hello': '0.2',
  'system.boot': '0.1',
  'system.health': '0.2',
  'system.activity': '0.2',
  'system.v1.version': '0.2',
  'system.v1.metrics': '0.2',
  'feed.changes': '0.1',
  'streams.ack': '0.2',
  'streams.cancel': '0.2',
  'vault.status': '0.2',
  'vault.setup': '0.2',
  'settings.all': '0.2',
  'settings.set': '0.2',
  'settings.reset': '0.2',
  'settings.importLegacy': '0.2',
  'settings.legacyReview': '0.2',
  'settings.dismissLegacyReview': '0.2',
  'settings.shortcuts': '0.2',
  'settings.setShortcut': '0.2',
  'profile.get': '0.2',
  'profile.update': '0.2',
  'onboarding.status': '0.2',
  'onboarding.complete': '0.2',
  'onboarding.starterTeam': '0.2',
  'onboarding.createTeam': '0.2',
  'app.chooseFolder': '0.2',
  'agents.list': '0.2',
  'agents.get': '0.2',
  'agents.update': '0.2',
  'agents.pause': '0.2',
  'agents.resume': '0.2',
  'agents.archive': '0.2',
  'agents.unarchive': '0.2',
  'agents.delete': '0.2',
  'agents.reorder': '0.2',
  'agents.activity': '0.2',
  'agents.instructionVersions': '0.2',
  'agents.restoreInstructions': '0.2',
  'agents.templates': '0.2',
  'agents.saveTemplate': '0.2',
  'agents.renameTemplate': '0.2',
  'agents.deleteTemplate': '0.2',
  'agents.restoreTemplate': '0.2',
  'agents.validate': '0.2',
  'agents.draft': '0.2',
  'agents.saveDraft': '0.2',
  'agents.discardDraft': '0.2',
  'agents.create': '0.2',
  'agents.duplicate': '0.2',
  'conversations.list': '0.2',
  'conversations.get': '0.2',
  'conversations.create': '0.2',
  'conversations.update': '0.2',
  'conversations.markRead': '0.2',
  'conversations.markUnread': '0.2',
  'conversations.finish': '0.2',
  'conversations.archive': '0.2',
  'conversations.reopen': '0.2',
  'conversations.delete': '0.2',
  'search.query': '0.2',
  // The Secure Form of L03 §5.4: how a key reaches `providers.addCredential` (M2).
  'secrets.createForm': '0.2',
  'secrets.submitRequested': '0.2',
  'secrets.cancelRequested': '0.2',
  // L04 §3, contract 0.3 (M2).
  'providers.list': '0.3',
  'providers.models': '0.3',
  'providers.catalogue': '0.3',
  'providers.profile': '0.3',
  'providers.resolveEffort': '0.3',
  'providers.defaults': '0.3',
  'providers.modelUsage': '0.3',
  'providers.addConnection': '0.3',
  'providers.updateConnection': '0.3',
  'providers.removeConnection': '0.3',
  'providers.addCredential': '0.3',
  'providers.updateCredential': '0.3',
  'providers.setDefaultCredential': '0.3',
  'providers.removeCredential': '0.3',
  'providers.test': '0.3',
  'providers.syncModels': '0.3',
  'providers.setModelEnabled': '0.3',
  'providers.discoverLocal': '0.3',
  'providers.pullModel': '0.3',
  'providers.pullProgress': '0.3',
  'providers.refreshUsage': '0.3',
  'providers.setDefault': '0.3',
  'providers.setFallback': '0.3',
  'providers.setDefaultEffort': '0.3',
  'providers.setModelOverride': '0.3',
  'providers.setPriceOverride': '0.3',
  'providers.refreshCatalogue': '0.3',
} as const satisfies Partial<Record<ProcedurePath, string>>;

export type MockPath = keyof typeof MOCK_IMPLEMENTED;

export const MOCK_PATHS = Object.keys(MOCK_IMPLEMENTED) as MockPath[];

/** `system.hello` capabilities of the mock: `path@since` for every implemented procedure. */
export function mockCapabilities(): string[] {
  return MOCK_PATHS.map((path) => `${path}@${MOCK_IMPLEMENTED[path]}`);
}
