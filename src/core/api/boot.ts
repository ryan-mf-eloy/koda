import type { OnboardingStatus, User } from '@koda/contracts/entities/profile';
import type { Principal } from '@koda/contracts/principal';
import type { Boot, Hello } from '@koda/contracts/rpc';
import { ListInputSchema as AgentListInputSchema } from '@koda/contracts/rpc/agents';
import { ListInputSchema as ConversationListInputSchema } from '@koda/contracts/rpc/conversations';
import type { SettingsAll } from '@koda/contracts/rpc/settings';
import {
  SETTINGS_REGISTRY,
  SETTINGS_REGISTRY_VERSION,
  SETTING_KEYS,
  resolveDefault,
  type DefaultEnv,
} from '@koda/contracts/settings';
import type { OsUser, OsUserInfo } from './ports';
import type { AgentsFacade } from './routes/agents';
import type { ConversationsFacade } from './routes/conversations';
import type { SettingsFacade } from './routes/settings';

export interface BootDeps {
  hello(principal: Principal): Hello;
  platform: string;
  osUser: OsUser;
  settings: SettingsFacade | undefined;
  agents: AgentsFacade | undefined;
  conversations: ConversationsFacade | undefined;
}

const EMPTY_PAGE = { items: [], nextCursor: null };

/**
 * `system.boot` (L01 §3.3): one round trip for first paint. Each part comes from its module's
 * facade; until a module lands its part is the contract's empty or default value: registry
 * defaults, onboarding not completed, the `usr_local` profile named after the OS account, empty
 * sidebar pages. `status` is `null` until M3.
 */
export function createBoot(deps: BootDeps): (principal: Principal) => Promise<Boot> {
  return async (principal) => {
    const [settings, onboarding, profile, agents, conversations] = await Promise.all([
      deps.settings ? deps.settings.all(principal) : defaultSettings(deps),
      deps.settings ? deps.settings.onboardingStatus() : notOnboarded(),
      deps.settings ? deps.settings.profile() : placeholderProfile(deps.osUser),
      deps.agents ? deps.agents.list(AgentListInputSchema.parse({}), principal) : EMPTY_PAGE,
      deps.conversations
        ? deps.conversations.list(ConversationListInputSchema.parse({}), principal)
        : EMPTY_PAGE,
    ]);
    return {
      hello: deps.hello(principal),
      settings,
      onboarding,
      profile,
      sidebar: { agents, conversations },
      status: null,
    };
  };
}

function notOnboarded(): OnboardingStatus {
  return { firstRun: true };
}

/**
 * Registry defaults on this machine (L26 §5.1: no row = default). What only main knows (system
 * languages, OS reduced motion) is unknown until P5 asks the HostBridge, so the derived defaults
 * fall back to `en` and `false`.
 */
async function defaultSettings(deps: Pick<BootDeps, 'osUser' | 'platform'>): Promise<SettingsAll> {
  const { homeDir } = await deps.osUser.info();
  const env: DefaultEnv = {
    homeDir,
    pathSeparator: deps.platform === 'win32' ? '\\' : '/',
    systemLanguages: [],
    osReducedMotion: false,
    firstRunLocale: 'en',
    locale: 'en',
  };
  const workspace: Record<string, unknown> = {};
  const device: Record<string, unknown> = {};
  for (const key of SETTING_KEYS) {
    const target = SETTINGS_REGISTRY[key].scope === 'workspace' ? workspace : device;
    target[key] = resolveDefault(key, env);
  }
  // The registry decides the shape of both records; the output schema checks it on the way out.
  return {
    workspace: workspace as SettingsAll['workspace'],
    device: device as SettingsAll['device'],
    registryVersion: SETTINGS_REGISTRY_VERSION,
  };
}

/**
 * The profile before P5 creates the row: `usr_local` named after the OS account (L26 §5.3 without
 * the git-config step), no email.
 */
async function placeholderProfile(osUser: OsUser): Promise<User> {
  const name = profileName(await osUser.info());
  return { id: 'usr_local', name, email: null, initials: initialsOf(name) };
}

function profileName(info: OsUserInfo): string {
  const name = (info.fullName ?? '').trim() || info.username.trim();
  return name.slice(0, 80) || '?';
}

/** L26 §2.3: first letters of the first and last words; one word → its first two letters. */
function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const first = words[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1] ?? '') : '';
  const letters = last
    ? [...first].slice(0, 1).concat([...last].slice(0, 1))
    : [...first].slice(0, 2);
  return letters.join('').toUpperCase() || '?';
}
