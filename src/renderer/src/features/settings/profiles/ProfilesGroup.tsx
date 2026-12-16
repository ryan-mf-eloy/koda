import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GitProfile, ID } from '@/domain';
import { MascotLoader } from '@/design-system/mascots';
import { Button, ComingSoon, toast } from '@/design-system/primitives';
import { services, useQuery, useResource } from '@/services';
import { useGitIntegrations } from '@/services/integrations';
import {
  assignedProfileId,
  assignments,
  profileUsage,
  useGitProfiles,
  useGitProfilesStore,
  type GitProfileInput,
} from '@/shared/git-profiles';
import { SettingGroup } from '../components/SettingGroup';
import { isRowVisible, useSettingsSearch } from '../lib/search-context';
import {
  copyLabel,
  newProfileDraft,
  profileRows,
  removalPlan,
  removeTarget,
  toInput,
} from '../lib/git-profile-view';
import { ProfileDialog } from './ProfileDialog';
import { ProfileRow } from './ProfileRow';
import { RemoveProfileDialog } from './RemoveProfileDialog';

interface Editing {
  id?: ID;
  input: GitProfileInput;
  /** The row the dialog was opened from, for focus to go back to. */
  from?: ID;
}

const ADD_BUTTON_ID = 'git-profiles-add';

/**
 * Puts focus back on a profile's row (or "Add profile" when the row is gone) once a dialog
 * closes. The dialogs open from rows and menus rather than from a trigger they own.
 */
function focusRow(id: ID | undefined) {
  requestAnimationFrame(() => {
    const row = id
      ? document.querySelector<HTMLElement>(`[data-profile="${CSS.escape(id)}"] button`)
      : null;
    (row ?? document.getElementById(ADD_BUTTON_ID))?.focus();
  });
}

/** Settings → Git → Profiles: the identities agents work as, one picked per project. */
export function ProfilesGroup() {
  const { t } = useTranslation('settings');
  const search = useSettingsSearch();
  const { profiles, status } = useGitProfiles();
  const byRepo = useGitProfilesStore((state) => state.byRepo);
  const store = useGitProfilesStore.getState;
  const integrations = useGitIntegrations();
  const repos = useResource(() => services.code.repos(), []);
  const user = useQuery('profile.get', {});

  const [editing, setEditing] = useState<Editing>();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [removing, setRemoving] = useState<GitProfile>();
  const [removeOpen, setRemoveOpen] = useState(false);
  /** Where focus goes when the profile dialog closes; a new profile's row after adding it. */
  const focusAfter = useRef<ID | undefined>(undefined);

  if (!isRowVisible(search, 'gitProfiles')) return null;

  const usage = profileUsage(profiles, repos.data ?? [], assignments(repos.data ?? [], byRepo));
  const rows = profileRows(profiles, integrations.data, usage);
  const ready = status === 'ready';

  const openDialog = (next: Editing) => {
    focusAfter.current = next.from;
    setEditing(next);
    setDialogOpen(true);
  };
  const closeDialog = (open: boolean) => {
    setDialogOpen(open);
    if (!open) focusRow(focusAfter.current);
  };
  const add = () => openDialog({ input: newProfileDraft(integrations.data, user.data) });
  const duplicate = (profile: GitProfile) =>
    openDialog({
      from: profile.id,
      input: {
        ...toInput(profile),
        label: copyLabel(
          profile.label,
          profiles.map((item) => item.label),
          t('profiles.copy'),
        ),
      },
    });

  const submit = (input: GitProfileInput) => {
    if (editing?.id) store().update(editing.id, input);
    else focusAfter.current = store().add(input);
  };

  const makeDefault = (profile: GitProfile) => {
    const snapshot = { profiles: store().profiles, byRepo: store().byRepo };
    store().setDefault(profile.id);
    toast({
      tone: 'success',
      title: t('profiles.toasts.defaultChanged', { label: profile.label }),
      action: { label: t('common:actions.undo'), onClick: () => store().restore(snapshot) },
    });
  };

  const remove = (profile: GitProfile, choice: ID | undefined) => {
    const snapshot = { profiles: store().profiles, byRepo: store().byRepo };
    const plan = removalPlan(profile, profiles, usage[profile.id] ?? 0);
    // Projects that picked it in their stored settings move too, not only this session's picks.
    for (const repo of repos.data ?? []) {
      if (assignedProfileId(repo, store().byRepo) === profile.id)
        store().assign(repo.id, profile.id);
    }
    store().remove(profile.id, removeTarget(plan, choice));
    toast({
      tone: 'success',
      title: t('profiles.toasts.removed', { label: profile.label }),
      action: { label: t('common:actions.undo'), onClick: () => store().restore(snapshot) },
    });
  };

  const addButton = (
    <Button
      id={ADD_BUTTON_ID}
      size="sm"
      variant="secondary"
      icon={<Plus strokeWidth={1.75} />}
      onClick={add}
    >
      {t('profiles.add')}
    </Button>
  );

  let content;
  if (status === 'unavailable') {
    content = <ComingSoon />;
  } else if (!ready) {
    content = <MascotLoader variant="inline" className="py-3" />;
  } else if (rows.length === 0) {
    content = (
      <div className="flex flex-col items-start gap-3 py-4">
        <p className="text-sm text-fg-muted">{t('profiles.empty')}</p>
        {addButton}
      </div>
    );
  } else {
    content = rows.map((row) => (
      <ProfileRow
        key={row.profile.id}
        row={row}
        onEdit={() =>
          openDialog({ id: row.profile.id, from: row.profile.id, input: toInput(row.profile) })
        }
        onMakeDefault={() => makeDefault(row.profile)}
        onDuplicate={() => duplicate(row.profile)}
        onRemove={() => {
          setRemoving(row.profile);
          setRemoveOpen(true);
        }}
      />
    ));
  }

  return (
    <>
      <SettingGroup
        id="profiles"
        description={t('profiles.intro')}
        action={ready && rows.length > 0 ? addButton : undefined}
      >
        {content}
      </SettingGroup>
      {editing ? (
        <ProfileDialog
          open={dialogOpen}
          onOpenChange={closeDialog}
          editingId={editing.id}
          initial={editing.input}
          profiles={profiles}
          integrations={
            integrations.data ??
            (integrations.status === 'unavailable' || integrations.status === 'error'
              ? []
              : undefined)
          }
          user={user.data}
          onSubmit={submit}
        />
      ) : null}
      <RemoveProfileDialog
        open={removeOpen}
        profile={removing}
        profiles={profiles}
        projects={removing ? (usage[removing.id] ?? 0) : 0}
        onOpenChange={(open) => {
          setRemoveOpen(open);
          if (!open) focusRow(removing?.id);
        }}
        onConfirm={(choice) => removing && remove(removing, choice)}
      />
    </>
  );
}
