import type { AcpAgent } from '@koda/contracts/entities/runtime-access';
import type { InputOf } from '../../procedures';
import type { MockContext } from '../handlers/types';
import { fail, result } from '../kernel';
import { privateForm } from '../connections/shared';
import { hashOf } from '../connections/config';
import { LIMITS, limitReached } from '../providers-ops';
import { emptyConnection } from '../providers-seed';
import type { Handlers } from '../code/shared';
import { googlePeer } from './state';

const reserved = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'COLORTERM',
  'TZ',
  'NO_COLOR',
  'FORCE_COLOR',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'SYSTEMROOT',
  'SYSTEMDRIVE',
  'COMSPEC',
  'PATHEXT',
  'WINDIR',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMFILES',
  'PROGRAMDATA',
  'PROCESSOR_ARCHITECTURE',
  'NUMBER_OF_PROCESSORS',
  'OS',
  'DISPLAY',
  'WAYLAND_DISPLAY',
  '__CF_USER_TEXT_ENCODING',
  'TMPDIR',
  'TMP',
  'TEMP',
  'PWD',
  'TERM',
  'PAGER',
  'SSH_ASKPASS',
  'SSH_AUTH_SOCK',
  'GNUPGHOME',
  'GPG_TTY',
  'COPILOT_CONNECTION_TOKEN',
  'CODEX_HOME',
  'CLAUDE_CONFIG_DIR',
  'COPILOT_HOME',
  'MAVEN_OPTS',
  'PLAYWRIGHT_BROWSERS_PATH',
  'PIP_CACHE_DIR',
  'GOMODCACHE',
  'CARGO_HOME',
  'GRADLE_USER_HOME',
  'YARN_CACHE_FOLDER',
  'PNPM_STORE_DIR',
  'UV_PYTHON_INSTALL_DIR',
  'UV_CACHE_DIR',
]);
function assertAllowed(key: string) {
  const upper = key.toUpperCase();
  if (
    reserved.has(upper) ||
    /^(?:PROMPT_COMMAND|LC_|ELECTRON_|KODA_|LD_|DYLD_|NODE_|PYTHON|BASH_|ENV$|GIT_|RUBY|BUNDLE_|PERL|XDG_|NPM_|__PROTO__|SHELLOPTS|ZDOTDIR|BUN_)/.test(
      upper,
    )
  )
    fail('runtime.blocked_by_policy');
}
async function add(input: InputOf<'runtimes.addAcpAgent'>, ctx: MockContext) {
  const { providers, runtimes } = ctx.state;
  const id = ctx.kernel.newId('acp');
  const name = input.name.trim();
  const args = input.args ?? [];
  const env = input.env ?? [];
  const command = input.command;
  if (
    [command, ...args, name, input.registryId ?? ''].some(
      (v) =>
        v.includes('\0') || /^(?:--?)?(?:token|password|api[-_]key)(?:=|$)|:\/\/[^/\s]+@/i.test(v),
    )
  )
    fail('runtime.blocked_by_policy');
  if (!command.trim() || command.split('/').includes('..')) fail('runtime.not_executable');
  if (googlePeer({ ...input, args }) && !env.some((item) => item.key === 'GEMINI_API_KEY'))
    fail('runtime.blocked_by_policy');
  const reviewHash = await hashOf([
    id,
    input.connectionId,
    name,
    input.registryId,
    command,
    args,
    env,
  ]);
  const pairs = env.map((item) => {
    assertAllowed(item.key);
    return privateForm(ctx, item.secretFormId, 'provider-credential', input.connectionId);
  });
  if (
    new Set(pairs).size !== pairs.length ||
    pairs.some((f) => f.fieldNames.length !== 1 || f.secretFields.length !== 1)
  )
    fail('secure_form.not_found');
  if (runtimes.agents.size >= 496) limitReached('connections');
  const connection = input.connectionId
    ? providers.connection(input.connectionId)
    : emptyConnection('acp', ctx.kernel.newId('prv'));
  if (connection.brand !== 'acp') fail('provider.subscription_unsupported');
  if (!input.connectionId) {
    if (providers.connections.length >= LIMITS.connections) limitReached('connections');
    if (providers.connections.some((c) => c.name.toLowerCase() === name.toLowerCase()))
      fail('provider.label_taken');
    connection.name = name;
    connection.removable = true;
    providers.connections.push(connection);
  }
  for (const pair of pairs) pair.claimed = true;
  const row: AcpAgent = {
    id,
    connectionId: connection.id,
    name,
    command,
    args,
    env: env.map((e) => e.key),
    trusted: false,
    reviewHash,
    ...(input.registryId ? { registryId: input.registryId } : {}),
  };
  runtimes.agents.set(id, row);
  return result(row, providers.touch(connection.id));
}
export const acpHandlers = {
  'runtimes.addAcpAgent': add,
  'runtimes.trustAcpAgent': ({ id, reviewHash }, ctx) => {
    const { runtimes, providers, vault } = ctx.state;
    if (vault.state !== 'unlocked') fail('vault.locked');
    const agent = runtimes.agents.get(id) ?? fail('provider.not_found');
    providers.connection(agent.connectionId);
    if (agent.reviewHash !== reviewHash) fail('runtime.ack_stale');
    agent.trusted = true;
    return result(agent, providers.touch(agent.connectionId));
  },
} satisfies Handlers;
