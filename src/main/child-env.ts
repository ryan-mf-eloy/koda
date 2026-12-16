import { BASE_ENV, PLATFORM_ENV } from '@koda/contracts/security/child-env';

// Only actual locale categories are needed at boot. An arbitrary LC_* name may hold a secret.
const LOCALE_ENV = [
  'LC_ALL',
  'LC_CTYPE',
  'LC_COLLATE',
  'LC_MESSAGES',
  'LC_MONETARY',
  'LC_NUMERIC',
  'LC_TIME',
  'LC_PAPER',
  'LC_NAME',
  'LC_ADDRESS',
  'LC_TELEPHONE',
  'LC_MEASUREMENT',
  'LC_IDENTIFICATION',
];

/**
 * The trusted desktop Core must authenticate its own proxy tunnels (L03 §5.11). It removes
 * proxy userinfo when building the separate environments for its children (§5.5).
 */
export function desktopCoreEnvironment(
  source: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  testHooks = __KODA_TEST_HOOKS__,
): Record<string, string> {
  const names = [...BASE_ENV, ...LOCALE_ENV, ...(PLATFORM_ENV[platform] ?? [])];
  // Tests can exercise the release policy. A caller cannot opt a release build into test hooks.
  if (__KODA_TEST_HOOKS__ && testHooks) {
    names.push('KODA_TEST_PROVIDER_BASE', 'KODA_FAULTS');
    if (platform === 'darwin') names.push('CFFIXED_USER_HOME');
    if (platform === 'linux') names.push('XAUTHORITY');
  }

  // Windows ignores case, but Core consumers use canonical spellings. Keep only one proxy alias.
  const key = (name: string) =>
    platform === 'win32' ? name.replace(/[a-z]/g, (c) => c.toUpperCase()) : name;
  const allowed = new Map<string, string>();
  for (const name of names) {
    if (!allowed.has(key(name))) allowed.set(key(name), name);
  }

  const env: Record<string, string> = {};
  for (const original of Object.keys(source)) {
    const name = allowed.get(key(original));
    if (name === undefined || Object.hasOwn(env, name)) continue;
    const value = source[Object.hasOwn(source, name) ? name : original];
    if (value !== undefined) env[name] = value;
  }
  return env;
}
