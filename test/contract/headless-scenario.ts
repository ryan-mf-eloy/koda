import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFakeProviderServer, type FakeProviderServer } from '../fake-provider-http';
import { HeadlessCanaries } from './headless-canaries';
import { startCore, type RealCore } from './real-core';

async function createDirs(root: string, prefix = '') {
  const dataDir = join(root, prefix + 'data');
  const home = join(root, prefix + 'home');
  const temp = join(root, prefix + 'temp');
  await mkdir(dataDir);
  await mkdir(home);
  await mkdir(temp);
  await writeFile(join(dataDir, '.koda-dev'), '');
  return { dataDir, home, temp };
}

export type HeadlessScenario = Awaited<ReturnType<typeof headlessScenario>>;

/** Only a root created here can reach the scanner. A shared scripted server outlives the scenario. */
export async function headlessScenario(shared?: FakeProviderServer) {
  const root = await mkdtemp(join(tmpdir(), 'koda-contract-'));
  const remove = () => rm(root, { recursive: true, force: true });
  try {
    const dirs = await createDirs(root);
    const provider = shared ?? (await startFakeProviderServer());
    const firstRequest = provider.requests.length;
    const guard = new HeadlessCanaries();
    const cores: RealCore[] = [];
    const launch = async (pair: typeof dirs, faults?: string, codePicker = false) => {
      // Git records physical checkout paths. Keep the picker, worktree root and dev data on the same spelling even when the OS aliases its temp directory.
      const paths = codePicker
        ? {
            home: await realpath(pair.home),
            dataDir: await realpath(pair.dataDir),
            temp: await realpath(pair.temp),
          }
        : pair;
      const core = await startCore(paths, provider, guard, faults, codePicker);
      cores.push(core);
      return core;
    };
    const verify = () => guard.verify(root, provider.requests.slice(firstRequest));
    const cleanup = async () => {
      try {
        const stopped = await Promise.allSettled(cores.map((core) => core.stop()));
        if (!shared) stopped.push(...(await Promise.allSettled([provider.close()])));
        await verify();
        if (stopped.some((result) => result.status === 'rejected'))
          throw new Error('Headless scenario failed to stop');
      } finally {
        await remove();
      }
    };
    let closing: Promise<void> | undefined;
    return {
      dirs,
      provider,
      start: (faults?: string, codePicker = false) => launch(dirs, faults, codePicker),
      async peer() {
        const pair = await createDirs(root, 'peer-');
        return { dataDir: pair.dataDir, core: await launch(pair) };
      },
      verify,
      close: () => (closing ??= cleanup()),
    };
  } catch (error) {
    await remove();
    throw error;
  }
}
