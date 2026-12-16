import {
  MAIN_TO_CORE_CALLS,
  type MainCallParams,
  type MainCallResult,
  type ServiceCall,
} from '@koda/contracts/host-bridge';
import type { ArtifactsModule } from '../../artifacts';
import { KodaError } from '../../kernel';
import { inspectDrop, type PathGrants } from '../../secrets';
import type { UploadsModule } from '../../uploads';
import type { Core } from './types';

interface FileHostDeps {
  paths: Pick<PathGrants, 'grant'>;
  allowed(path: string): boolean;
  resolveBlob: UploadsModule['resolve'];
  resolveFrame: ArtifactsModule['resolveFrame'];
  resolveMcp(input: MainCallParams<'frames.resolve'>): Promise<MainCallResult<'frames.resolve'>>;
}

function invalid(): never {
  throw new KodaError('path.grant_invalid');
}

function parse<T>(
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  params: unknown,
) {
  const result = schema.safeParse(params);
  if (!result.success) throw new KodaError('rpc.invalid_input');
  return result.data;
}

export function fileHost(deps: FileHostDeps) {
  const desktops = new Map<string, symbol>();
  const recordClient: Core['recordClient'] = (change, client) => {
    if (client.kind !== 'desktop' || client.principal !== 'local-desktop') return;
    if (change === 'connected') desktops.set(client.clientId, Symbol());
    else desktops.delete(client.clientId);
  };

  async function grant({ clientId, paths, identities }: MainCallParams<'paths.grant'>) {
    const port = desktops.get(clientId);
    if (!port || !identities) invalid();
    const targets = [];
    for (const [index, path] of paths.entries()) {
      const expected = identities[index];
      if (!expected || !deps.allowed(path)) invalid();
      targets.push(await inspectDrop(path, expected));
    }
    if (desktops.get(clientId) !== port || !targets.every(({ path }) => deps.allowed(path)))
      invalid();
    return { tokens: deps.paths.grant(targets, clientId) };
  }

  async function read<T>(clientId: string | undefined, load: () => Promise<T>) {
    if (!clientId) return null;
    const port = desktops.get(clientId);
    if (!port) return null;
    const result = await load();
    return desktops.get(clientId) === port ? result : null;
  }

  async function call(method: Exclude<ServiceCall, 'media.fetchImage'>, params: unknown) {
    switch (method) {
      case 'paths.grant':
        return grant(parse(MAIN_TO_CORE_CALLS[method].params, params));
      case 'blobs.resolve':
        return deps.resolveBlob(parse(MAIN_TO_CORE_CALLS[method].params, params));
      case 'frames.resolve': {
        const input = parse(MAIN_TO_CORE_CALLS[method].params, params);
        return read(input.clientId, () => deps.resolveMcp(input));
      }
      case 'artifacts.resolveFrame': {
        const input = parse(MAIN_TO_CORE_CALLS[method].params, params);
        return read(input.clientId, () => deps.resolveFrame(input));
      }
      default:
        throw new KodaError('rpc.not_found');
    }
  }

  return { call, recordClient, clear: () => desktops.clear() };
}
