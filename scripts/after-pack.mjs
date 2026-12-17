import { join } from 'node:path';
import { Arch } from 'electron-builder';
import { preparePtyHelper } from './pty-helper.mjs';

/** electron-builder loads the named hook on the staged app before code signing. */
export async function afterPack({ appOutDir, electronPlatformName, packager, arch }) {
  if (electronPlatformName !== 'darwin' && electronPlatformName !== 'mas') return;
  const moduleRoot = join(
    appOutDir,
    packager.appInfo.productFilename + '.app',
    'Contents',
    'Resources',
    'app.asar.unpacked',
    'node_modules',
    'node-pty',
  );
  const target = Arch[arch];
  for (const cpu of target === 'universal' ? ['arm64', 'x64'] : [target]) {
    preparePtyHelper(moduleRoot, cpu);
  }
}
