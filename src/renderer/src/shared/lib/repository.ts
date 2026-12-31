import { repository } from '../../../../../package.json';

/** The page of the repository in `package.json#repository`: the only place of this address (L26 §5.10). */
export const REPOSITORY = repository.url.replace(/^git\+/, '').replace(/\.git$/, '');

export const releaseNotes = (version: string) =>
  `${REPOSITORY}/releases/tag/v${encodeURIComponent(version)}`;
