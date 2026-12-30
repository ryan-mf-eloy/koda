import type { MissingPart, PackagePart } from '../../src/contracts/build-manifest.ts';

/**
 * The parts that a package may go without for now (R5262). Whoever builds one of them takes its row
 * away in the same change: the build and the smoke run fail while a part is there and also here.
 */
export const KNOWN_GAPS: Readonly<Partial<Record<PackagePart, MissingPart['reason']>>> = {
  'host-helpers/win32-x64/koda-desk.exe': 'program_not_written',
  'host-helpers/win32-arm64/koda-desk.exe': 'program_not_written',
  'host-helpers/darwin-x64/koda-desk': 'program_not_written',
  'host-helpers/darwin-arm64/koda-desk': 'program_not_written',
};
