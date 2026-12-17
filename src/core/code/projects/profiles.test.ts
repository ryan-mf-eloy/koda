import { expect, it } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { fixture, caller } from './fixture';
import { profiles, identity } from './profiles';

it('L20 AC 10 / L20 AC 21: attaches only compatible Bitbucket accounts, restores default and assignment with a bounded undo', async ({
  onTestFinished,
}) => {
  const t = migratedTestDb();
  onTestFinished(() => t.close());
  const { deps, root, copy } = await fixture(t, 'sha1');
  const api = profiles(deps);
  const accountId = t.ids.next('acc');
  const input = {
    authorName: 'Tester',
    authorEmail: 'one@example.invalid',
    label: 'Test',
    provider: 'bitbucket',
    accountId,
    signing: { kind: 'none' },
  } as const;
  expect(() => api.createGitProfile(input, caller)).toThrow('profile.invalid');
  deps.account = () => ({ provider: 'bitbucket', accountState: 'ok', handle: 'test' });
  const first = (await api.createGitProfile(input, caller)).value;
  expect(first).toMatchObject({ isDefault: true, handle: 'test' });
  const second = (
    await api.createGitProfile(
      {
        authorName: 'Test',
        authorEmail: 'two@example.invalid',
        label: 'Local',
        provider: 'local',
        signing: { kind: 'none' },
      },
      caller,
    )
  ).value;
  expect(() => identity(deps, first.id, 'github')).toThrow('git.profile_incompatible');
  expect(identity(deps, second.id, 'github')?.id).toBe(second.id);
  const id = copy.repoId;
  t.db.write(({ conn }) =>
    conn
      .prepare(
        "insert into repos (id,path,name,owner,forge,object_format,default_branch,git_profile_id,created_at,updated_at) values(?,?,'test','example','bitbucket','sha1','main',?,0,0)",
      )
      .run(id, root, first.id),
  );
  expect((await api.listGitProfiles({}, caller)).usage[first.id]).toBe(1);
  const removed = await api.removeGitProfile({ id: first.id, moveTo: second.id }, caller);
  expect(removed.value.movedRepoIds).toEqual([id]);
  expect((await api.listGitProfiles({}, caller)).usage[second.id]).toBe(1);
  await api.restoreGitProfiles({ snapshotToken: removed.value.snapshotToken }, caller);
  expect((await api.listGitProfiles({}, caller)).usage[first.id]).toBe(1);
  const again = await api.removeGitProfile({ id: first.id }, caller);
  t.clock.advance(30001);
  expect(() =>
    api.restoreGitProfiles({ snapshotToken: again.value.snapshotToken }, caller),
  ).toThrow('profile.undo_expired');
});
