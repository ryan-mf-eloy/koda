import * as z from 'zod';
import {
  AbsolutePathSchema,
  AgentIdSchema,
  CrashEndpointSchema,
  DensitySchema,
  DoNotDisturbSchema,
  GlobSchema,
  HeaderNameSchema,
  HttpsOriginSchema,
  HttpsUrlSchema,
  LandingPageSchema,
  LocaleSchema,
  PermissionModeSchema,
  RouteSchema,
  ShortcutOverridesSchema,
  ThemeSchema,
  TimezoneSchema,
  intRange as int,
  type Locale,
  type SettingScope,
} from './entities/settings';

/**
 * The registry of every setting key (L26 §5.1, R26: the only place a key is declared). Scope
 * `workspace` = `settings` table, `device` = `device_settings` per principal. Policy `L` =
 * local-only, `R` = remote-allowed, `S` = written only by `writtenBy`, never by `settings.set`
 * (`settings.forbidden`). A key without a row reads as its default; a write equal to the default
 * deletes the row.
 */

export type SettingPolicy = 'L' | 'R' | 'S';
/** Who applies the change: main subscribes to `settings` and applies the keys naming `main`. */
export type SettingEffect = 'renderer' | 'main' | 'core';

/** Defaults computed at read time from the machine (§5.1 "first-run default"). */
export type DerivedDefault =
  'system-locale' | 'first-run-locale' | 'os-reduced-motion' | 'locale-time-format';

export type DefaultSpec<T> =
  | { value: T }
  | { derive: DerivedDefault; fallback: T }
  /** An absolute path under the OS home directory, e.g. `['Koda', 'worktrees']`. */
  | { home: readonly string[] };

/** For `guardrails.*` (L09 §2.5, L03 §5.14): which direction is narrower. */
export type NarrowerDirection = 'lower' | 'higher' | 'longer-list' | 'shorter-list';

export interface SettingDef<Sc extends SettingScope, S extends z.ZodType> {
  scope: Sc;
  policy: SettingPolicy;
  schema: S;
  default: DefaultSpec<z.infer<S>>;
  /** L-doc that owns what the key does. */
  owner: string;
  effect: readonly SettingEffect[];
  /** Policy `S` only: the command that writes the key. */
  writtenBy?: string;
  /** `guardrails.*` rows carry a row MAC (L26 §2.1). */
  covered?: { narrower: NarrowerDirection };
}

type Extra = Pick<SettingDef<SettingScope, z.ZodType>, 'writtenBy' | 'covered'>;

function def<Sc extends SettingScope, S extends z.ZodType>(
  scope: Sc,
  policy: SettingPolicy,
  schema: S,
  dflt: DefaultSpec<z.infer<S>>,
  owner: string,
  effect: readonly SettingEffect[],
  extra: Extra = {},
): SettingDef<Sc, S> {
  return { scope, policy, schema, default: dflt, owner, effect, ...extra };
}

const W = 'workspace';
const D = 'device';
const v = <T>(value: T) => ({ value });
const bool = z.boolean();
const R_ = ['renderer'] as const;
const C_ = ['core'] as const;
const M_ = ['main'] as const;
const flag = (by: string) => ({ writtenBy: by });
const limits = { writtenBy: 'guardrails.setLimits', covered: { narrower: 'lower' } } as const;
const lower = { covered: { narrower: 'lower' } } as const;
const nullableInt = (min: number, max: number) => int(min, max).nullable();

export const SETTINGS_REGISTRY = {
  // Presentation and general
  theme: def(D, 'R', ThemeSchema, v('system' as const), 'L26 §5.1', ['renderer', 'main']),
  density: def(D, 'R', DensitySchema, v('comfortable' as const), 'L26 §5.1', R_),
  locale: def(D, 'R', LocaleSchema, { derive: 'system-locale', fallback: 'en' }, 'L26 §5.5', [
    'renderer',
    'main',
  ]),
  agentLocale: def(W, 'R', LocaleSchema, { derive: 'first-run-locale', fallback: 'en' }, 'L07', C_),
  reduceMotion: def(D, 'R', bool, { derive: 'os-reduced-motion', fallback: false }, 'L26 §5.1', R_),
  animateMascots: def(D, 'R', bool, v(true), 'L26 §5.1', R_),
  usageDisplay: def(D, 'R', z.enum(['used', 'remaining']), v('used' as const), 'L22', R_),
  statusBarDetail: def(D, 'R', z.enum(['compact', 'detailed']), v('detailed' as const), 'L22', R_),
  fontSize: def(D, 'R', int(12, 15), v(13), 'L26 §5.1', R_),
  chatWidth: def(
    D,
    'R',
    z.enum(['narrow', 'comfortable', 'wide']),
    v('comfortable' as const),
    'L26 §5.1',
    R_,
  ),
  sendWith: def(D, 'R', z.enum(['enter', 'mod-enter']), v('enter' as const), 'L26 §5.4', R_),
  landingPage: def(D, 'R', LandingPageSchema, v('last' as const), 'L26 §5.9', R_),
  'nav.lastRoute': def(D, 'R', RouteSchema.nullable(), v(null), 'L30', R_),
  launchAtLogin: def(W, 'L', bool, v(false), 'L26 §5.7', M_),
  confirmClose: def(W, 'L', bool, v(true), 'L01 §5.5', M_),
  permissionMode: def(W, 'L', PermissionModeSchema, v('ask' as const), 'L10', C_),
  workspaceFolder: def(W, 'L', AbsolutePathSchema, { home: ['Koda'] }, 'L26 §5.8', C_),
  'workspace.leadAgentId': def(W, 'R', AgentIdSchema.nullable(), v(null), 'L10', C_),
  dateFormat: def(
    D,
    'R',
    z.enum(['auto', 'dmy', 'mdy', 'ymd']),
    v('auto' as const),
    'L26 §5.5',
    R_,
  ),
  timeFormat: def(
    D,
    'R',
    z.enum(['12h', '24h']),
    { derive: 'locale-time-format', fallback: '12h' },
    'L26 §5.5',
    R_,
  ),
  timezone: def(W, 'R', TimezoneSchema, v('auto'), 'L26 §5.5', C_),
  'notifications.needsYou': def(W, 'R', bool, v(true), 'L25', C_),
  'notifications.finished': def(W, 'R', bool, v(true), 'L25', C_),
  'notifications.failed': def(W, 'R', bool, v(true), 'L25', C_),
  'notifications.mentions': def(W, 'R', bool, v(true), 'L25', C_),
  'notifications.sounds': def(W, 'R', bool, v(false), 'L25', C_),
  'notifications.doNotDisturb': def(
    W,
    'R',
    DoNotDisturbSchema,
    v({ enabled: false, from: '22:00', to: '08:00' }),
    'L25 §5.8',
    C_,
  ),
  'notifications.badge': def(W, 'R', bool, v(true), 'L25 §5.12', M_),
  'notifications.escalateAfterMinutes': def(W, 'R', nullableInt(0, 60), v(3), 'L25 §5.11', C_),
  'notifications.idleSeconds': def(W, 'R', int(15, 600), v(60), 'L25 §5.10', C_),
  'shortcuts.overrides': def(D, 'R', ShortcutOverridesSchema, v({}), 'L26 §5.4', [
    'renderer',
    'main',
  ]),
  'git.branchPrefix': def(
    W,
    'R',
    z.string().regex(/^[A-Za-z0-9._/-]{0,32}$/),
    v('koda/'),
    'L20',
    C_,
  ),
  'git.autoFetch': def(W, 'R', z.enum(['off', '5m', '15m', '60m']), v('15m' as const), 'L20', C_),
  'git.worktreePath': def(W, 'L', AbsolutePathSchema, { home: ['Koda', 'worktrees'] }, 'L20', C_),
  'git.projectsFolder': def(W, 'L', AbsolutePathSchema, { home: ['Koda', 'projects'] }, 'L20', C_),
  'git.autoCleanupWorktrees': def(
    W,
    'L',
    z.enum(['off', '1d', '7d', '30d']),
    v('off' as const),
    'L20',
    C_,
  ),
  'git.coAuthor': def(W, 'R', bool, v(true), 'L20', C_),
  'git.draftPrs': def(W, 'R', bool, v(true), 'L20', C_),
  'terminal.scrollback': def(W, 'R', int(1_000, 100_000), v(10_000), 'L20', C_),
  'updates.auto': def(W, 'L', bool, v(true), 'L29', M_),
  'updates.channel': def(W, 'L', z.enum(['stable', 'beta']), v('stable' as const), 'L29', M_),
  'backup.auto': def(W, 'L', bool, v(true), 'L02', C_),
  'backup.keep': def(W, 'L', int(1, 30), v(7), 'L02', C_),
  'storage.workspaceLimitBytes': def(
    W,
    'L',
    nullableInt(2 ** 30, 10 * 2 ** 40),
    v(null),
    'L02 §5.12',
    C_,
  ),
  'onboarding.completedAt': def(
    W,
    'S',
    z.number().int().min(0).nullable(),
    v(null),
    'L26 §4.1',
    C_,
    flag('onboarding.complete'),
  ),
  'onboarding.skipped': def(W, 'S', bool, v(false), 'L26 §4.1', C_, flag('onboarding.complete')),

  // Engine, work and safety
  'providers.maxRetries': def(W, 'R', int(0, 8), v(4), 'L04', C_),
  'providers.testTimeoutSeconds': def(W, 'R', int(5, 60), v(20), 'L04 §5.5', C_),
  'catalogue.refreshHours': def(W, 'R', int(6, 168), v(24), 'L04', C_),
  'catalogue.networkRefresh': def(W, 'L', bool, v(true), 'L04', C_),
  'runtimes.claudeCli': def(W, 'S', bool, v(false), 'L05 §5.10', C_, flag('runtimes.setFlag')),
  'runtimes.codex': def(W, 'S', bool, v(false), 'L05 §5.10', C_, flag('runtimes.setFlag')),
  'runtimes.copilot': def(W, 'S', bool, v(false), 'L05 §5.10', C_, flag('runtimes.setFlag')),
  'runtimes.grokBuild': def(W, 'S', bool, v(false), 'L05 §5.10', C_, flag('runtimes.setFlag')),
  'runtimes.acpGeneric': def(W, 'S', bool, v(false), 'L05 §5.10', C_, flag('runtimes.setFlag')),
  'labs.mcpApps': def(W, 'L', bool, v(false), 'L15 §5.13', ['core', 'renderer']),
  'runtimes.maxProcesses': def(W, 'L', int(1, 32), v(8), 'L05 §5.12', C_),
  'runtimes.idleProcessMinutes': def(W, 'L', int(1, 60), v(10), 'L05 §5.12', C_),
  'runtimes.turnCapMinutes': def(W, 'L', int(1, 240), v(30), 'L05 §5.12', C_),
  'mcp.runtime.preferManaged': def(W, 'L', bool, v(false), 'L15 §5.17', C_),
  'runs.globalLimit': def(W, 'R', int(1, 32), v(6), 'L06', C_),
  'runs.autoResume': def(W, 'L', z.enum(['off', 'safe']), v('safe' as const), 'L06', C_),
  'tools.deferThresholdTokens': def(W, 'R', int(0, 50_000), v(15_000), 'L08 §5.8', C_),
  'tools.trashRetentionDays': def(W, 'L', int(1, 30), v(7), 'L08 §5.7', C_),
  'memory.consolidation': def(W, 'R', bool, v(true), 'L11', C_),
  'memory.embeddingDownloadAccepted': def(W, 'L', bool, v(false), 'L11', C_),
  'automations.maxRunsPerHour': def(W, 'R', int(10, 300), v(100), 'L18', C_),
  'automations.autoPauseAfter': def(W, 'R', int(2, 20), v(5), 'L18', C_),
  'automations.webhookBaseUrl': def(W, 'L', HttpsOriginSchema.nullable(), v(null), 'L18 §5.5', C_),
  'automations.webhookPort': def(W, 'L', int(1024, 65_535), v(47_823), 'L18 §5.5', C_),
  'automations.eventPollSeconds': def(W, 'R', int(30, 900), v(60), 'L18 §5.7.2', C_),
  'automations.reconcileMinutes': def(W, 'R', int(5, 60), v(15), 'L18 §5.7.2', C_),
  'automations.relayWebhooks': def(W, 'L', bool, v(false), 'L18 §5.7.2', C_),
  'automations.wakeToRun': def(W, 'L', bool, v(false), 'L18 §5.4', ['core', 'main']),
  'channels.assignmentsPerRequest': def(W, 'R', int(1, 20), v(8), 'L19', C_),
  'channels.activePerConversation': def(W, 'R', int(1, 8), v(2), 'L19', C_),
  'channels.maxDepth': def(W, 'R', int(1, 3), v(2), 'L19', C_),
  'channels.delegatesPerRun': def(W, 'R', int(1, 20), v(8), 'L19', C_),
  'usage.retentionDays': def(W, 'L', int(90, 3_650), v(400), 'L21', C_),
  'guardrails.limits.unattendedWallMinutes': def(
    W,
    'S',
    int(1, 240),
    v(30),
    'L09 §5.12',
    C_,
    limits,
  ),
  'guardrails.limits.identicalCalls': def(W, 'S', int(2, 10), v(3), 'L09 §5.12', C_, limits),
  'guardrails.limits.repeatedCallResults': def(W, 'S', int(1, 10), v(3), 'L09 §5.12', C_, limits),
  'guardrails.limits.consecutiveFailures': def(W, 'S', int(3, 50), v(10), 'L09 §5.12', C_, limits),
  'guardrails.approvalExpiry.attendedMinutes': def(
    W,
    'S',
    int(60, 10_080),
    v(1_440),
    'L09 §5.8',
    C_,
    limits,
  ),
  'guardrails.approvalExpiry.unattendedMinutes': def(
    W,
    'S',
    int(5, 240),
    v(30),
    'L09 §5.8',
    C_,
    limits,
  ),
  'guardrails.approvalExpiry.remoteCallMinutes': def(
    W,
    'S',
    int(1, 60),
    v(10),
    'L09 §5.8',
    C_,
    limits,
  ),
  'guardrails.denylistExtra': def(W, 'L', z.array(GlobSchema).max(200), v([]), 'L03', C_, {
    covered: { narrower: 'longer-list' },
  }),
  'guardrails.sandboxReadExtra': def(
    W,
    'L',
    z.array(AbsolutePathSchema).max(100),
    v([]),
    'L09 §5.10',
    C_,
    { covered: { narrower: 'shorter-list' } },
  ),
  'guardrails.tasks.maxChainDepth': def(W, 'L', int(1, 3), v(2), 'L09 §5.6.3', C_, lower),
  'guardrails.tasks.maxSystemStartsPerRootRun': def(
    W,
    'L',
    int(0, 20),
    v(5),
    'L09 §5.6.3',
    C_,
    lower,
  ),
  'guardrails.auditRetentionDays': def(W, 'L', int(7, 3_650), v(90), 'L09 §5.17', C_, {
    covered: { narrower: 'higher' },
  }),
  'computer.browser.enabled': def(W, 'L', bool, v(true), 'L23', C_),
  'computer.browser.headless': def(W, 'L', bool, v(false), 'L23', C_),
  'computer.browser.engine': def(
    W,
    'L',
    z.enum(['playwright-chromium', 'chrome', 'msedge']),
    v('playwright-chromium' as const),
    'L23 §5.1',
    C_,
  ),
  'computer.desktop.enabled': def(W, 'L', bool, v(false), 'L23', ['core', 'main']),
  'computer.frames.retentionDays': def(W, 'L', int(0, 365), v(30), 'L23 §5.10', C_),
  'computer.browser.contextIdleMinutes': def(W, 'L', int(1, 60), v(10), 'L23 §5.1', C_),
  'computer.browser.maxSessionMinutes': def(W, 'L', int(1, 240), v(60), 'L23 §5.7', C_),
  'computer.browser.takeOverMinutes': def(W, 'L', int(5, 240), v(30), 'L23 §5.8', C_),
  'computer.desktop.maxSessionMinutes': def(W, 'L', int(1, 120), v(30), 'L23 §5.7', C_),
  'computer.desktop.maxActions': def(W, 'L', int(10, 2_000), v(300), 'L23 §5.7', C_),
  'computer.desktop.typeDelayMs': def(W, 'L', int(0, 50), v(8), 'L23 §5.4', C_),
  'computer.desktop.uinputOptIn': def(W, 'L', bool, v(false), 'L23 §5.4', C_),
  'hosts.maxOfflineHours': def(W, 'L', int(1, 168), v(24), 'L24b §5.26', C_),
  'hosts.coreIdleExitHours': def(W, 'L', int(1, 168), v(24), 'L24b §5.13', C_),
  'hosts.sessionRetentionDays': def(W, 'L', int(1, 30), v(7), 'L24b §5.23', C_),
  'hosts.watchPollSeconds': def(W, 'R', int(2, 60), v(5), 'L24b §5.5', C_),
  'remote.enabled': def(W, 'L', bool, v(false), 'L24', C_),
  'remote.reach': def(
    W,
    'L',
    z.enum(['local', 'tailscale', 'tunnel', 'lan', 'relay']),
    v('local' as const),
    'L24 §5.1',
    C_,
  ),
  'remote.port': def(W, 'L', int(1024, 65_535), v(7_319), 'L24', C_),
  'remote.publicOrigin': def(W, 'L', HttpsOriginSchema.nullable(), v(null), 'L24 §5.1', C_),
  'remote.tunnelClientHeader': def(W, 'L', HeaderNameSchema.nullable(), v(null), 'L24 §5.7', C_),
  'remote.relay.url': def(W, 'L', HttpsUrlSchema.nullable(), v(null), 'L24 §5.8', C_),
  'remote.keepAwake': def(W, 'L', bool, v(false), 'L24', M_),
  'remote.deviceLifetimeDays': def(W, 'L', int(1, 365), v(30), 'L24 §5.4', C_),
  'diagnostics.crashUpload.enabled': def(W, 'L', bool, v(false), 'L29 §5.9.2', M_),
  'diagnostics.crashUpload.endpoint': def(W, 'L', CrashEndpointSchema, v(''), 'L29 §5.9.2', M_),
} as const;

export type SettingsRegistry = typeof SETTINGS_REGISTRY;
export type SettingKey = keyof SettingsRegistry;
export type SettingValue<K extends SettingKey> = z.infer<SettingsRegistry[K]['schema']>;
export type WorkspaceSettingKey = {
  [K in SettingKey]: SettingsRegistry[K]['scope'] extends 'workspace' ? K : never;
}[SettingKey];
export type DeviceSettingKey = Exclude<SettingKey, WorkspaceSettingKey>;

/** Bumped whenever a key is added, removed or changes schema; `settings.all` returns it. */
export const SETTINGS_REGISTRY_VERSION = 1;

export const SETTING_KEYS = Object.keys(SETTINGS_REGISTRY) as SettingKey[];

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTINGS_REGISTRY, key);
}

export function settingDef(key: string): SettingDef<SettingScope, z.ZodType> | undefined {
  return isSettingKey(key) ? SETTINGS_REGISTRY[key] : undefined;
}

/** What the Core knows about this machine when it resolves a derived default. */
export interface DefaultEnv {
  homeDir: string;
  pathSeparator: '/' | '\\';
  /** `app.getPreferredSystemLanguages()` (main, through the host bridge). */
  systemLanguages: readonly string[];
  osReducedMotion: boolean;
  /** The desktop's first-run `locale` (for `agentLocale`). */
  firstRunLocale: Locale;
  /** The caller's effective `locale` (for `timeFormat`). */
  locale: Locale;
}

function systemLocale(languages: readonly string[]): Locale {
  return languages[0]?.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';
}

function derive(kind: DerivedDefault, env: DefaultEnv): unknown {
  switch (kind) {
    case 'system-locale':
      return systemLocale(env.systemLanguages);
    case 'first-run-locale':
      return env.firstRunLocale;
    case 'os-reduced-motion':
      return env.osReducedMotion;
    case 'locale-time-format':
      return env.locale === 'en' ? '12h' : '24h';
  }
}

/** The registry default of `key` on this machine. */
export function resolveDefault<K extends SettingKey>(key: K, env: DefaultEnv): SettingValue<K> {
  const spec: DefaultSpec<unknown> = SETTINGS_REGISTRY[key].default;
  if ('value' in spec) return spec.value as SettingValue<K>;
  if ('derive' in spec) return derive(spec.derive, env) as SettingValue<K>;
  const home = env.homeDir.replace(/[\\/]+$/, '');
  return [home, ...spec.home].join(env.pathSeparator) as SettingValue<K>;
}

/** Keys that no longer exist (§5.1 "Removed keys"); `settings.set` answers `settings.unknown_key`. */
export const REMOVED_SETTING_KEYS = {
  storeLocally: 'every conversation is stored locally; the row became Data folder',
  telemetry: 'no usage data is collected; crash upload is diagnostics.crashUpload.enabled',
  doNotDisturb: 'notifications.doNotDisturb',
  dndFrom: 'notifications.doNotDisturb',
  dndTo: 'notifications.doNotDisturb',
  badge: 'notifications.badge',
  'remote.escalateAfterMinutes': 'notifications.escalateAfterMinutes',
  'remote.idleSeconds': 'notifications.idleSeconds',
  'computer.stopHotkey': 'the shortcut stop-computer-use',
  'profile.timeZone': 'timezone',
  'remote.bind': 'remote.reach',
  'remote.tls': 'remote.reach',
  'remote.relay.enabled': 'remote.reach',
  'guardrails.limits.stepsPerRun': 'per agent (L10 max_steps_per_run)',
  'guardrails.limits.attendedWallMinutes': 'per agent (L10 max_run_minutes)',
} as const satisfies Record<string, string>;

/**
 * UI rows stored outside the registry (§5.1 "Stored elsewhere"): settings-index row id → owner.
 * Ids already used by `settings-index.ts` are kept (`gitProfiles`, `providersList`,
 * `integrationsList`); the others name the rows of the new sections (§5.2).
 */
export const SETTINGS_STORED_ELSEWHERE = {
  gitProfiles: 'L20 git_profiles',
  providersList: 'L04 (read-only view)',
  integrationsList: 'L16 (read-only view)',
  embeddingModel: 'L11 embedding spaces (memory.setEmbeddingModel)',
  allowUnsandboxed: 'L09 unsandboxed_targets (guardrails.setAllowUnsandboxed)',
  budgets: 'L09 budgets',
  guardrailRules: 'L09 rules',
  egressHosts: 'L09 egress hosts',
  runtimeDisclosures: 'L05 runtime_disclosures',
  vault: 'L03 vault',
  imageHosts: 'L03 image hosts',
  auditLog: 'L03 audit log',
  remoteDevices: 'L24 devices',
  hosts: 'L24b hosts',
  archivedAgents: 'L10 agents',
} as const satisfies Record<string, string>;
