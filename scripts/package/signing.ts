/** The part of the configuration that depends on the track of L29 §5.4. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MacConfiguration, WindowsConfiguration } from 'electron-builder';
import { trackOf, type Env } from './track.ts';

/**
 * Unsigned is ad hoc for a Mac: one with Apple silicon starts nothing without a signature. The
 * hardened runtime would refuse every library then, because no two have the same team.
 */
export function macSigning(env: NodeJS.ProcessEnv): MacConfiguration {
  if (trackOf('darwin', env) === 'unsigned')
    return { identity: '-', hardenedRuntime: false, gatekeeperAssess: false, notarize: false };
  // The names that electron-builder reads. `notarytool` takes the key as a file only.
  env['CSC_LINK'] = env['MAC_CERT_P12_BASE64'];
  env['CSC_KEY_PASSWORD'] = env['MAC_CERT_PASSWORD'];
  const folder = mkdtempSync(join(tmpdir(), 'koda-notary-'));
  process.once('exit', () => rmSync(folder, { recursive: true, force: true }));
  const key = join(folder, 'key.p8');
  writeFileSync(key, env['APPLE_API_KEY_P8'] ?? '', { mode: 0o600 });
  env['APPLE_API_KEY'] = key;
  const entitlements = 'scripts/package/mac/entitlements.plist';
  return {
    hardenedRuntime: true,
    notarize: true,
    entitlements,
    entitlementsInherit: entitlements,
  };
}

/** Azure Trusted Signing reads its three secrets from the environment itself. */
export function windowsSigning(env: Env): WindowsConfiguration {
  if (trackOf('win32', env) === 'unsigned') return {};
  return {
    forceCodeSigning: true,
    signExts: ['.node', '.dll'],
    azureSignOptions: {
      endpoint: env['AZURE_SIGNING_ENDPOINT'] ?? '',
      codeSigningAccountName: env['AZURE_SIGNING_ACCOUNT'] ?? '',
      certificateProfileName: env['AZURE_SIGNING_PROFILE'] ?? '',
      publisherName: env['AZURE_SIGNING_PUBLISHER'] ?? '',
    },
  };
}
