import { create } from 'zustand';
import type { GitProfile, ID, Repo } from '@/domain';
import { resolveRepoProfile, type GitProfileInput, type RepoProfile } from './lib';

interface GitProfilesState {
  profiles: GitProfile[];
  /**
   * Profile picked in this session per project. `null` means "follow the default"; a missing
   * key means the project's stored `gitProfileId` still applies.
   */
  byRepo: Record<ID, ID | null>;
  /** `unavailable`: the Core does not serve the profiles yet ("Coming soon"). */
  status: 'idle' | 'ready' | 'unavailable';
  /** Fills the store once with the stored profiles (the app does this at start). */
  seed: (profiles: GitProfile[]) => void;
  /** The profiles cannot be read on this build: nothing is invented in their place. */
  markUnavailable: () => void;
  /** Adds a profile and returns its id. The first profile becomes the default. */
  add: (input: GitProfileInput) => ID;
  update: (id: ID, patch: Partial<GitProfileInput>) => void;
  setDefault: (id: ID) => void;
  /**
   * Removes a profile. Projects that picked it move to `moveTo`, or follow the default when it
   * is omitted. Removing the default promotes `moveTo`, else the first remaining profile.
   */
  remove: (id: ID, moveTo?: ID) => void;
  /** Puts back profiles and assignments, to undo a change. */
  restore: (snapshot: Pick<GitProfilesState, 'profiles' | 'byRepo'>) => void;
  /** Picks the profile of a project; `null` follows the default. */
  assign: (repoId: ID, profileId: ID | null) => void;
  reset: () => void;
}

let sequence = 0;

export const useGitProfilesStore = create<GitProfilesState>((set, get) => ({
  profiles: [],
  byRepo: {},
  status: 'idle',
  seed: (profiles) => {
    if (get().status === 'ready') return;
    set({ profiles, status: 'ready' });
  },
  markUnavailable: () => {
    if (get().status === 'idle') set({ status: 'unavailable' });
  },
  add: (input) => {
    sequence += 1;
    const id = `gp-new-${sequence}`;
    set((state) => ({
      profiles: [...state.profiles, { ...input, id, isDefault: state.profiles.length === 0 }],
    }));
    return id;
  },
  update: (id, patch) =>
    set((state) => ({
      profiles: state.profiles.map((profile) =>
        profile.id === id ? { ...profile, ...patch } : profile,
      ),
    })),
  setDefault: (id) =>
    set((state) =>
      state.profiles.some((profile) => profile.id === id)
        ? {
            profiles: state.profiles.map((profile) => ({
              ...profile,
              isDefault: profile.id === id,
            })),
          }
        : state,
    ),
  remove: (id, moveTo) =>
    set((state) => {
      const removed = state.profiles.find((profile) => profile.id === id);
      if (!removed) return state;
      let profiles = state.profiles.filter((profile) => profile.id !== id);
      const target = moveTo && profiles.some((profile) => profile.id === moveTo) ? moveTo : null;
      if (removed.isDefault && profiles.length) {
        const next = target ?? profiles[0]!.id;
        profiles = profiles.map((profile) => ({ ...profile, isDefault: profile.id === next }));
      }
      const byRepo = Object.fromEntries(
        Object.entries(state.byRepo).map(([repoId, profileId]) => [
          repoId,
          profileId === id ? target : profileId,
        ]),
      );
      return { profiles, byRepo };
    }),
  restore: (snapshot) => set({ profiles: snapshot.profiles, byRepo: snapshot.byRepo }),
  assign: (repoId, profileId) =>
    set((state) => ({ byRepo: { ...state.byRepo, [repoId]: profileId } })),
  reset: () => set({ profiles: [], byRepo: {}, status: 'idle' }),
}));

/** The profile id a project asks for: this session's pick, else the stored one. */
export function assignedProfileId(
  repo: Pick<Repo, 'id' | 'gitProfileId'>,
  byRepo: Record<ID, ID | null>,
): ID | null {
  return repo.id in byRepo ? (byRepo[repo.id] ?? null) : (repo.gitProfileId ?? null);
}

/** Every project's effective pick, for usage counts. */
export function assignments(
  repos: Pick<Repo, 'id' | 'gitProfileId'>[],
  byRepo: Record<ID, ID | null>,
): Record<ID, ID | null> {
  return Object.fromEntries(repos.map((repo) => [repo.id, assignedProfileId(repo, byRepo)]));
}

/** The profiles and whether they have loaded. */
export function useGitProfiles() {
  const profiles = useGitProfilesStore((state) => state.profiles);
  const status = useGitProfilesStore((state) => state.status);
  return { profiles, status };
}

/** The profile agents work under in a project, and whether it is just the default. */
export function useRepoGitProfile(
  repo: Pick<Repo, 'id' | 'gitProfileId'> | undefined,
): RepoProfile {
  const { profiles } = useGitProfiles();
  const byRepo = useGitProfilesStore((state) => state.byRepo);
  if (!repo) return { profile: undefined, inherited: true };
  return resolveRepoProfile(profiles, assignedProfileId(repo, byRepo));
}
