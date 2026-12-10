import { beforeEach, describe, expect, it } from 'vitest';
import type { GitProfile } from '@/domain';
import {
  assignedProfileId,
  assignments,
  authorLine,
  isCompatible,
  profileUsage,
  profilesForHost,
  resolveRepoProfile,
  useGitProfilesStore,
  validateProfile,
  type GitProfileInput,
} from './index';

const input = (label: string, extra: Partial<GitProfileInput> = {}): GitProfileInput => ({
  label,
  provider: 'github',
  integrationId: 'github',
  accountId: 'acc',
  authorName: 'Maya Costa',
  authorEmail: 'maya@acme.dev',
  signing: { kind: 'none' },
  ...extra,
});

const profile = (id: string, extra: Partial<GitProfile> = {}): GitProfile => ({
  ...input(id),
  id,
  isDefault: false,
  ...extra,
});

const work = profile('work', { isDefault: true });
const personal = profile('personal');
const client = profile('client', { provider: 'gitlab' });
const all = [work, personal, client];

describe('git profile rules', () => {
  it('uses the project pick when it exists, else the default', () => {
    expect(resolveRepoProfile(all, 'client')).toEqual({ profile: client, inherited: false });
    expect(resolveRepoProfile(all, null)).toEqual({ profile: work, inherited: true });
    expect(resolveRepoProfile(all, 'gone')).toEqual({ profile: work, inherited: true });
    expect(resolveRepoProfile([], 'work').profile).toBeUndefined();
  });

  it('matches profiles to hosts and lists usable ones first', () => {
    expect(isCompatible('github', 'github')).toBe(true);
    expect(isCompatible('gitlab', 'github')).toBe(false);
    expect(isCompatible('local', 'gitlab')).toBe(true);
    expect(isCompatible('bitbucket', 'local')).toBe(true);
    expect(profilesForHost(all, 'gitlab').map((item) => item.id)).toEqual([
      'client',
      'work',
      'personal',
    ]);
  });

  it('counts projects per profile, including the ones on the default', () => {
    const repos = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(profileUsage(all, repos, { a: 'client', b: null })).toEqual({
      work: 2,
      personal: 0,
      client: 1,
    });
  });

  it('validates what a profile needs', () => {
    expect(validateProfile(input('Work'))).toEqual([]);
    expect(validateProfile(input(' work '), [{ label: 'Work' }])).toEqual(['label-taken']);
    expect(
      validateProfile(
        input('', {
          authorName: ' ',
          authorEmail: 'nope',
          accountId: undefined,
          signing: { kind: 'ssh' },
        }),
      ),
    ).toEqual(['label', 'name', 'email', 'account', 'key']);
    expect(validateProfile(input('Local', { provider: 'local', accountId: undefined }))).toEqual(
      [],
    );
  });

  it('writes the author as git does', () => {
    expect(authorLine(work)).toBe('Maya Costa <maya@acme.dev>');
  });
});

describe('git profiles store', () => {
  const store = () => useGitProfilesStore.getState();
  beforeEach(() => {
    store().reset();
    useGitProfilesStore.setState({ profiles: all, status: 'ready' });
  });

  it('adds, edits and makes a profile the default', () => {
    const id = store().add(input('Side project'));
    expect(store().profiles.at(-1)).toMatchObject({ id, label: 'Side project', isDefault: false });
    store().update(id, { authorEmail: 'side@acme.dev' });
    store().setDefault(id);
    expect(
      store()
        .profiles.filter((item) => item.isDefault)
        .map((item) => item.id),
    ).toEqual([id]);
    expect(store().profiles.at(-1)?.authorEmail).toBe('side@acme.dev');
  });

  it('makes the first profile the default', () => {
    store().reset();
    store().add(input('Only'));
    expect(store().profiles[0]?.isDefault).toBe(true);
  });

  it('assigns a profile to a project and falls back to the stored one', () => {
    const repo = { id: 'web', gitProfileId: 'client' };
    expect(assignedProfileId(repo, store().byRepo)).toBe('client');
    store().assign('web', 'personal');
    expect(assignedProfileId(repo, store().byRepo)).toBe('personal');
    store().assign('web', null);
    expect(assignedProfileId(repo, store().byRepo)).toBeNull();
    expect(assignments([repo, { id: 'api' }], store().byRepo)).toEqual({ web: null, api: null });
  });

  it('moves projects when a profile is removed and keeps one default', () => {
    store().assign('web', 'personal');
    store().assign('api', 'personal');
    store().remove('personal', 'client');
    expect(store().byRepo).toEqual({ web: 'client', api: 'client' });
    store().remove('work');
    expect(store().profiles.map((item) => [item.id, item.isDefault])).toEqual([['client', true]]);
    store().remove('client');
    expect(store().profiles).toEqual([]);
    expect(store().byRepo).toEqual({ web: null, api: null });
  });

  it('restores a snapshot to undo', () => {
    const snapshot = { profiles: store().profiles, byRepo: store().byRepo };
    store().remove('work');
    store().restore(snapshot);
    expect(store().profiles).toEqual(all);
  });
});
