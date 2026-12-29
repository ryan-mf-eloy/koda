/** The searchable map of every setting row: which section and group it lives in. */

export type SettingsSectionId =
  | 'profile'
  | 'general'
  | 'appearance'
  | 'language'
  | 'notifications'
  | 'shortcuts'
  | 'providers'
  | 'integrations'
  | 'tasks'
  | 'automations'
  | 'labs'
  | 'memory'
  | 'git'
  | 'privacy'
  | 'about';

export const settingsSections: SettingsSectionId[] = [
  'profile',
  'general',
  'appearance',
  'language',
  'notifications',
  'shortcuts',
  'providers',
  'integrations',
  'tasks',
  'automations',
  'labs',
  'memory',
  'git',
  'privacy',
  'about',
];

export function isSectionId(value: string | undefined): value is SettingsSectionId {
  return settingsSections.includes(value as SettingsSectionId);
}

export interface SettingEntry {
  /** Row id; its texts live at `rows.<id>.label` / `rows.<id>.description`. */
  id: string;
  section: SettingsSectionId;
  /** Group id; its title lives at `groups.<group>`. */
  group: string;
}

const rows = (section: SettingsSectionId, group: string, ids: string[]): SettingEntry[] =>
  ids.map((id) => ({ id, section, group }));

export const settingsIndex: SettingEntry[] = [
  ...rows('profile', 'localProfile', ['displayName', 'localEmail', 'profilePhoto']),
  ...rows('general', 'earlier', ['previousSettings']),
  ...rows('general', 'startup', ['launchAtLogin', 'landingPage']),
  ...rows('general', 'conversations', ['sendWith', 'confirmClose', 'permissionMode']),
  ...rows('general', 'workspace', ['workspaceFolder']),
  ...rows('appearance', 'theme', ['theme']),
  ...rows('appearance', 'layout', ['density', 'fontSize', 'chatWidth']),
  ...rows('appearance', 'motion', ['animateMascots', 'reduceMotion']),
  ...rows('appearance', 'statusBar', ['usageDisplay', 'statusBarDetail']),
  ...rows('language', 'language', ['language']),
  ...rows('language', 'formats', ['dateFormat', 'timeFormat', 'timezone']),
  ...rows('notifications', 'events', ['needsYou', 'finished', 'failed', 'mentions']),
  ...rows('notifications', 'delivery', ['sounds', 'doNotDisturb', 'badge']),
  ...rows('notifications', 'escalation', ['escalateAfterMinutes', 'idleSeconds']),
  ...rows('providers', 'providers', ['providersList']),
  ...rows('integrations', 'integrations', ['integrationsList', 'mcpApps']),
  ...rows('tasks', 'taskSources', ['taskSources']),
  ...rows('automations', 'automationLimits', ['maxRunsPerHour', 'autoPauseAfter', 'wakeToRun']),
  ...rows('automations', 'automationEvents', ['eventPollSeconds', 'reconcileMinutes']),
  ...rows('automations', 'automationWebhooks', [
    'webhookBaseUrl',
    'webhookPort',
    'relayWebhooks',
    'subscriptions',
  ]),
  ...rows('labs', 'agentRuntimes', [
    'agentClis',
    'maxProcesses',
    'idleProcessMinutes',
    'turnCapMinutes',
  ]),
  ...rows('memory', 'memorySearch', ['searchMode', 'localSearch', 'providerSearch']),
  ...rows('memory', 'reading', ['ocr', 'consolidate']),
  ...rows('git', 'profiles', ['gitProfiles']),
  ...rows('git', 'branches', [
    'branchPrefix',
    'autoFetch',
    'worktreePath',
    'projectsFolder',
    'autoCleanupWorktrees',
    'terminalScrollback',
  ]),
  ...rows('git', 'commits', ['coAuthor']),
  ...rows('git', 'pullRequests', ['draftPrs']),
  ...rows('privacy', 'telemetry', ['telemetry']),
  ...rows('privacy', 'storage', ['dataFolder', 'exportData', 'recountStorage', 'clearCache']),
  ...rows('privacy', 'imageHosts', ['remoteImages']),
  ...rows('privacy', 'backups', ['automaticBackups', 'backupRetention', 'backupNow', 'addAgents']),
  ...rows('privacy', 'danger', ['clearMemory', 'deleteAll']),
  ...rows('about', 'updates', ['checkUpdates', 'changelog', 'licenses', 'github']),
];

/** Lowercase without accents, so "notificacoes" finds "Notificações". */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Ids of the rows whose label, description, group or section title contain every word of the
 * query. `translate` maps an i18n key to text in the current language.
 */
export function filterSettings(
  entries: SettingEntry[],
  query: string,
  translate: (key: string) => string,
): Set<string> {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return new Set(entries.map((e) => e.id));
  return new Set(
    entries
      .filter((entry) => {
        const haystack = normalize(
          [
            translate(`rows.${entry.id}.label`),
            translate(`rows.${entry.id}.description`),
            translate(`groups.${entry.group}`),
            translate(`sections.${entry.section}`),
          ].join(' '),
        );
        return words.every((word) => haystack.includes(word));
      })
      .map((entry) => entry.id),
  );
}
